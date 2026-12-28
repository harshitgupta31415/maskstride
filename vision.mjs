/** Compact uint8 image adapter around the Blood WebAssembly module. */
export async function loadVision(bytes) {
  if (!bytes) {
    const url = new URL("./maskstride.wasm", import.meta.url);
    if (url.protocol === "file:") {
      const fs = await import("node:fs/promises");
      bytes = await fs.readFile(url);
    } else {
      const response = await fetch(url);
      if (!response.ok) throw Error("Maskstride kernel unavailable");
      bytes = await response.arrayBuffer();
    }
  }
  const {instance} = await WebAssembly.instantiate(bytes);
  const e = instance.exports;
  e.__wasm_call_ctors();

  function check(image, channels = [1, 3, 4]) {
    const {data, width, height} = image;
    if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray))
      throw TypeError("Expected Uint8Array or Uint8ClampedArray data");
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0) || width*height > 16777216)
      throw RangeError("Expected a positive width and height with at most 16 megapixels");
    const count = data.length/(width*height);
    if (!channels.includes(count)) throw RangeError("Bad data length or channel count");
    return count;
  }

  // Every allocation is local to one call. Return copies, never aliases into
  // growable Wasm memory. Read the memory buffer again after native calls.
  function invoke(image, size, run, read) {
    const {data, width, height} = image;
    const n = data.byteLength, aligned = Math.ceil(n/16)*16;
    const total = aligned + size;
    const ptr = e.blood_alloc(total, 16);
    if (!ptr) throw RangeError("Allocation failed");
    const out = ptr + aligned;
    try {
      new Uint8Array(e.memory.buffer, ptr, n).set(data);
      const status = run(ptr, n, out, BigInt(height), BigInt(width));
      if (status <= 0) throw RangeError("Invalid input to Blood kernel");
      if (read) return read(out, status);
      return {width, height, data: new Uint8Array(e.memory.buffer, out, size).slice()};
    } finally {
      e.blood_free(ptr, total);
    }
  }

  function cvtColor(image, code) {
    const channels = check(image);
    if (![4,6,7,8,10,11,40,41].includes(code)) throw RangeError("Unsupported color code");
    const n = image.width*image.height*([6,7,10,11].includes(code) ? 1 : 3);
    return invoke(image, n, (p,len,out) => e.ms_color(p,len,channels,code,out,n));
  }

  function threshold(image, cutoff = 127, maximum = 255, mode = 0) {
    check(image, [1]);
    if (![cutoff, maximum].every(x => Number.isInteger(x) && x >= 0 && x <= 255)
        || ![0,1,2,3,4,8,9,10,11,12].includes(mode)) throw RangeError("Invalid threshold");
    const size = image.data.length;
    return invoke(image, size,
      (p,n,out) => e.ms_threshold(p,n,cutoff,maximum,mode,out,n),
      (out,status) => [status-1, {width:image.width, height:image.height,
        data:new Uint8Array(e.memory.buffer, out, size).slice()}]);
  }

  function measure(image) {
    check(image, [1]);
    return invoke(image, 40, (p,n,out,h,w) => e.ms_measure(p,n,h,w,out,5),
      out => {
        const [count, ...box] = Array.from(new BigUint64Array(e.memory.buffer, out, 5), Number);
        return {count, box};
      });
  }

  function filter(image, op) {
    check(image, [1]);
    const size = image.data.length;
    return invoke(image, size+9, (p,n,out,h,w) => {
      new Uint8Array(e.memory.buffer, out+n, 9).fill(1);
      return e.ms_morph(p,n,h,w,out+n,9,3n,3n,op,out,n);
    }, out => ({width:image.width,height:image.height,
                data:new Uint8Array(e.memory.buffer,out,size).slice()}));
  }

  function connectedComponents(image, connectivity=8) {
    check(image, [1]);
    if (![4,8].includes(connectivity)) throw RangeError("Choose 4 or 8 neighbors");
    return invoke(image, image.data.length*4, (p,n,out,h,w) =>
      e.ms_label(p,n,h,w,connectivity,out,n), (out,count) => ({
        count, labels:new Int32Array(e.memory.buffer,out,image.data.length).slice()
      }));
  }
  // A flat coordinate array per contour and four hierarchy indexes per row.
  function findContours(image, mode = 3, method = 2) {
    check(image, [1]);
    if (![0,1,2,3].includes(mode) || ![1,2].includes(method))
      throw RangeError("Unsupported contour retrieval or approximation");
    if (image.data.length > 4194304)
      throw RangeError("Contour tracing is limited to 4 megapixels in WebAssembly");
    let capacity = Math.max(256, Math.ceil(image.data.length / 8));
    let rows = Math.max(128, Math.ceil(image.data.length / 128));
    for (let retry = 0; retry < 2; ++retry) {
      const size = 16 + capacity * 8 + rows * 24;
      const result = invoke(image, size,
        (p,n,out,h,w) => e.ms_contours(p,n,h,w,mode,method,
          out+16,capacity*2,out+16+capacity*8,rows*6,out,2),
        (out,status) => {
          const [used,count] = Array.from(new BigUint64Array(e.memory.buffer,out,2),Number);
          if (status === 2) { capacity=used; rows=count; return null; }
          const points = new Int32Array(e.memory.buffer,out+16,used*2).slice();
          const meta = new Int32Array(e.memory.buffer,out+16+capacity*8,count*6);
          const hierarchy = new Int32Array(4*count), contours = [];
          for (let i=0; i<count; ++i) {
            const k=6*i;
            contours.push(points.subarray(2*meta[k], 2*meta[k+1]));
            hierarchy.set(meta.subarray(k+2,k+6), 4*i);
          }
          return {contours, hierarchy};
        });
      if (result) return result;
    }
    throw Error("Input changed during contour tracing");
  }

  function geometry(curve, closed = true) {
    if (!(curve instanceof Int32Array) || curve.length%2 || curve.length > 33554432)
      throw TypeError("Expected an Int32Array of x,y pairs");
    const data = new Uint8Array(curve.buffer,curve.byteOffset,curve.byteLength);
    return invoke({data, width:0, height:0}, 48,
      (p,n,out)=>e.ms_geometry(p,n/4,Number(Boolean(closed)),out,6),
      out=>new Float64Array(e.memory.buffer,out,6).slice());
  }

  function contourArea(curve, oriented = false) {
    const value = geometry(curve)[0];
    return oriented ? value : Math.abs(value);
  }

  function arcLength(curve, closed) {
    return geometry(curve, closed)[1];
  }

  function measureComponents(image,connectivity=8) {
    const {count,labels}=connectedComponents(image,connectivity)
    if(count>20001)throw RangeError('Too many components for a single report')
    const {width,height}=image
    const offset=Math.ceil(labels.byteLength/8)*8
    const centers=offset+Math.ceil(count*20/8)*8
    const size=centers+count*16
    const base=e.blood_alloc(size,16)
    if(!base)throw RangeError('Allocation failed')
    try{
      new Int32Array(e.memory.buffer,base,labels.length).set(labels)
      if(e.ms_stats(base,labels.length,BigInt(height),BigInt(width),
                    base+offset,count*5,base+centers,count*2)!==1)throw Error('Component measurement failed')
      const s=new Int32Array(e.memory.buffer,base+offset,count*5)
      const c=new Float64Array(e.memory.buffer,base+centers,count*2)
      return Array.from({length:count-1},(_,i)=>{
        const id=i+1
        return {id,area:s[id*5+4],box:[...s.subarray(id*5,id*5+4)],centroid:[c[id*2],c[id*2+1]]}
      })
    }finally{e.blood_free(base,size)}
  }

  function match(history,boxes,threshold) {
    const n=history.length/8,m=boxes.length/4
    if(!n)return new Int32Array()
    const size=4*(history.length+boxes.length+n+m)
    const base=e.blood_alloc(size,16)
    if(!base)throw RangeError('Allocation failed')
    try{
      const b=base+history.byteLength, out=b+boxes.byteLength
      new Int32Array(e.memory.buffer,base,history.length).set(history)
      new Int32Array(e.memory.buffer,b,boxes.length).set(boxes)
      if(e.ms_associate(base,history.length,b,boxes.length,threshold,out,n+m)!==1)
        throw RangeError('Invalid association input')
      return new Int32Array(e.memory.buffer,out,n).slice()
    }finally{e.blood_free(base,size)}
  }

  // Keep only two observations per active track. Consumers own the event log.
  function createTracker({minIoU=.25,maxMissed=1}={}) {
    if(!Number.isFinite(minIoU)||minIoU<=0||minIoU>1||
       !Number.isInteger(maxMissed)||maxMissed<0||maxMissed>10000)
      throw RangeError('Use 0 < minIoU <= 1 and maxMissed from 0 to 10000')
    let frame=0,serial=1,active=[],closed=false
    function push(detections) {
      if(closed)throw Error('Tracker has finished')
      if(!Array.isArray(detections)||detections.length>1024)throw RangeError('Expected up to 1024 boxes')
      const boxes=new Int32Array(detections.length*4)
      for(const [i,box] of detections.entries()){
        if(!Array.isArray(box)||box.length!==4)throw TypeError('Expected [x,y,width,height]')
        for(let j=0;j<4;j++){
          const v=box[j]
          if(!Number.isInteger(v)||v<(j<2?0:1)||v>2147483647)throw RangeError('Invalid bounding box')
          boxes[4*i+j]=v
        }
      }
      const history=new Int32Array(active.length*8)
      active.forEach(({last,previous},i)=>{
        const a=last.box,b=previous.box
        history.set([...a,a[0]-b[0],a[1]-b[1],Math.max(1,last.frame-previous.frame),frame-last.frame],i*8)
      })
      const picks=match(history,boxes,minIoU)
      const next=[],events=[],used=new Set()
      let nextID=serial
      function observe(i,prior){
        const id=prior?.id??nextID++
        const last={frame,box:[...boxes.subarray(i*4,i*4+4)]}
        next.push({id,last,previous:prior?.last??last})
        events.push({id,frame,event:prior?'match':'birth',detection:i,box:last.box.slice()})
        used.add(i)
      }
      active.forEach((track,i)=>{
        if(picks[i]!==-1)observe(picks[i],track)
        else if(frame-track.last.frame>maxMissed)
          events.push({id:track.id,frame,event:'exit',lastSeen:track.last.frame})
        else next.push(track)
      })
      for(let i=0;i<detections.length;i++)if(!used.has(i))observe(i)
      if(next.length>1024)throw RangeError('Active track limit exceeded')
      active=next
      serial=nextID
      frame++
      return events
    }
    function finish(){
      closed=true
      const exits=active.map(t=>({id:t.id,frame,event:'exit',lastSeen:t.last.frame}))
      active=[]
      return exits
    }
    return {push,finish}
  }

  return {createTracker, measureComponents, cvtColor, threshold, measure, findContours, contourArea, arcLength,
          RETR_EXTERNAL:0, RETR_LIST:1, RETR_CCOMP:2, RETR_TREE:3,
          CHAIN_APPROX_NONE:1, CHAIN_APPROX_SIMPLE:2, erode:a=>filter(a,0), dilate:a=>filter(a,1),
          connectedComponents, COLOR_BGR2GRAY:6, COLOR_RGB2GRAY:7, COLOR_RGBA2GRAY:11,
          COLOR_BGR2HSV:40, COLOR_RGB2HSV:41, THRESH_BINARY:0, THRESH_BINARY_INV:1, THRESH_OTSU:8};
}
