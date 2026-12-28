import { loadVision } from "./vision.mjs";
const el = id => document.getElementById(id);
const source = el("sourceImage"), mask = el("outputMask");
const ctx = source.getContext("2d", {willReadFrequently:true});
const result = mask.getContext("2d");
let vision, gray, pending, ticket = 0;
let stream = null, objectURL = null, movie = null, frameRequest = 0;
let lastRender = -Infinity;
const cleanCanvas = document.createElement("canvas");

function sourceStatus(text, live=false) {
  el("inputStatus").textContent = text;
  el("inputStatus").dataset.live = String(live);
}

function stopSource() {
  ++ticket;
  cancelAnimationFrame(frameRequest);
  cancelAnimationFrame(pending);
  if (stream) stream.getTracks().forEach(track=>track.stop());
  if (el("photoName").textContent === "Live camera") el("photoName").textContent="Last camera frame";
  stream = null;
  if (movie) {
    movie.onended = movie.onerror = null;
    movie.pause();
    movie.srcObject = null;
    movie.removeAttribute("src");
    movie.load();
  }
  movie = null;
  if (objectURL) URL.revokeObjectURL(objectURL);
  objectURL = null;
  lastRender = -Infinity;
  el("pickVideo").value = "";
  el("videoPlay").disabled = true;
  el("videoPlay").textContent = "Pause video";
  el("endStream").disabled = true;
  el("camera").disabled = false;
  sourceStatus("Stopped · Camera off");
}

function mediaFrame(ts) {
  const v = movie;
  if (!v || v.paused || v.ended) return;
  if (v.readyState >= 2 && ts-lastRender >= 1000/12 && v.videoWidth && v.videoHeight) {
    const scale = Math.min(1,640/Math.max(v.videoWidth,v.videoHeight));
    const w = Math.max(1,Math.round(v.videoWidth*scale));
    const h = Math.max(1,Math.round(v.videoHeight*scale));
    if (source.width!==w || source.height!==h) {
      source.width=w; source.height=h;
    }
    try {
      ctx.drawImage(v,0,0,w,h);
      prepare();
      lastRender=ts;
    } catch {
      stopSource();
      sourceStatus("Frame processing failed. Camera off.");
      return;
    }
  }
  frameRequest=requestAnimationFrame(mediaFrame);
}

async function startMedia(file) {
  stopSource();
  const token = ticket;
  const v = document.createElement("video");
  v.muted=true;
  v.playsInline=true;
  movie=v;
  el("endStream").disabled=false;
  try {
    if (file) {
      sourceStatus("Opening file · Camera off");
      objectURL=URL.createObjectURL(file);
      v.src=objectURL;
    } else {
      if (!navigator.mediaDevices?.getUserMedia) throw Error("Camera unavailable");
      el("camera").disabled=true;
      sourceStatus("Waiting for camera permission");
      const live=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
      if (token!==ticket || document.hidden) {
        live.getTracks().forEach(t=>t.stop());
        if (token===ticket) stopSource();
        return;
      }
      stream=live;
      v.srcObject=live;
      live.getVideoTracks().forEach(t=>t.addEventListener("ended",()=>{if (token===ticket) stopSource()}));
    }
    v.onended=()=>{if (token===ticket) {stopSource();sourceStatus("End of video · Camera off")}};
    v.onerror=()=>{if (token===ticket) {stopSource();sourceStatus("Video could not be decoded. Camera off.")}};
    await v.play();
    if(token!==ticket) return;
    el("photoName").textContent=file ? file.name : "Live camera";
    el("videoPlay").disabled=!file;
    el("pickImage").value="";
    sourceStatus(file ? "Local video · Camera off" : "Camera on · No audio", !file);
    frameRequest=requestAnimationFrame(mediaFrame);
  } catch {
    if(token!==ticket) return;
    stopSource();
    sourceStatus(file ? "Choose a browser-supported video file." : "Camera not available or permission denied. Camera off.");
  }
}

window.addEventListener("pagehide",stopSource);
document.addEventListener("visibilitychange",()=>{
  if (document.hidden && el("camera").disabled && !el("endStream").disabled) stopSource();
});

function prepare() {
  const {width, height} = source;
  const pixels = ctx.getImageData(0, 0, width, height);
  gray = vision.cvtColor(pixels, vision.COLOR_RGBA2GRAY);
  if (mask.width!==width || mask.height!==height) {
    mask.width=width;
    mask.height=height;
  }
  if (cleanCanvas.width!==width || cleanCanvas.height!==height) {
    cleanCanvas.width=width;
    cleanCanvas.height=height;
  }
  const size=cleanCanvas.width+" × "+cleanCanvas.height+" px";
  if (el("maskSize").textContent!==size) el("maskSize").textContent=size;
  render();
}

function example() {
  stopSource();
  sourceStatus("Sample · Camera off");
  el("showContours").checked=false;
  source.width = 640;
  source.height = 400;
  ctx.fillStyle = "#211517";
  ctx.fillRect(0,0,640,400);
  for (const [x,y,r,warm] of [[128,119,73,1],[306,240,100,0],[518,105,63,0],[510,289,53,1],[122,288,40,0]]) {
    const g=ctx.createRadialGradient(x-r*.31,y-r*.47,3,x,y,r);
    g.addColorStop(0,"#fffbe2");
    g.addColorStop(.45,warm?"#ff9e38":"#ff6941");
    g.addColorStop(.85,"#d52b0d");
    g.addColorStop(1,"#541712");
    ctx.fillStyle=g;
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
  }
  el("pickImage").value="";
  el("photoName").textContent="Studio sample";
  el("autoCut").checked=true;
  el("invertMask").checked=false;
  el("cleanMask").checked=true;
  prepare();
}

function render() {
  if (!gray) return;
  const {width, height} = gray;
  const automatic = el("autoCut").checked;
  const mode = (automatic ? vision.THRESH_OTSU : 0) | (el("invertMask").checked ? 1 : 0);
  const [cutoff,binary] = vision.threshold(gray, Number(el("cutoff").value),255,mode);
  const clean = el("cleanMask").checked ? vision.dilate(vision.erode(binary)) : binary;
  const {count,box} = vision.measure(clean);
  const regions = vision.connectedComponents(clean).count - 1;
  const image = result.createImageData(width,height);
  for (let j=0;j<clean.data.length;j++) {
    const i=j*4;
    image.data[i]=image.data[i+1]=image.data[i+2]=clean.data[j];
    image.data[i+3]=255;
  }
  cleanCanvas.getContext("2d").putImageData(image,0,0);
  const edges = el("showContours").checked;
  el("maskTitle").textContent=edges ? "Contour overlay" : "Binary mask";
  if (edges) {
    result.drawImage(source,0,0);
    const {contours} = vision.findContours(clean,vision.RETR_TREE,vision.CHAIN_APPROX_SIMPLE);
    result.strokeStyle="#4cffcb";
    result.lineWidth=Math.max(1,width/400);
    result.beginPath();
    for (const line of contours) {
      if (!line.length) continue;
      result.moveTo(line[0]+.5,line[1]+.5);
      for(let i=2;i<line.length;i+=2) result.lineTo(line[i]+.5,line[i+1]+.5);
      if (line.length===2) result.lineTo(line[0]+1.5,line[1]+.5);
      result.closePath();
    }
    result.stroke();
  } else {
    result.putImageData(image,0,0);
  }
  el("cutoff").value=cutoff;
  el("chosen").textContent=cutoff;
  el("area").textContent=count.toLocaleString("en-US");
  el("objectCount").textContent=regions.toLocaleString("en-US");
  el("box").textContent=count?box.join(", "):"Empty";
  el("photoNote").textContent=width+" × "+height+" px · 8-connected regions · Box in x, y, width, height";
  el("saveMask").disabled=false;
}

function refresh() {
  cancelAnimationFrame(pending);
  pending=requestAnimationFrame(()=>{
    try {render()} catch {el("photoNote").textContent="Processing failed. Try a smaller image."}
  });
}

async function choose() {
  const file = el("pickImage").files[0];
  if (!file) return;
  stopSource();
  const current = ticket;
  if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 16*1024*1024) {
    el("photoNote").textContent="Choose a JPEG, PNG or WebP image up to 16 MiB.";
    return;
  }
  let bitmap;
  try {
    bitmap=await createImageBitmap(file);
    if (current!==ticket) return;
    const scale=Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
    source.width=Math.max(1,Math.round(bitmap.width*scale));
    source.height=Math.max(1,Math.round(bitmap.height*scale));
    ctx.fillStyle="black";
    ctx.fillRect(0,0,source.width,source.height);
    ctx.drawImage(bitmap,0,0,source.width,source.height);
    el("photoName").textContent=file.name;
    sourceStatus("Local photo · Camera off");
    prepare();
  } catch {
    if(current===ticket) el("photoNote").textContent="Could not read this file. Try a different photo.";
  } finally { bitmap?.close() }
}

el("saveMask").onclick=()=>cleanCanvas.toBlob(blob=>{
  if (!blob) {
    el("photoNote").textContent="PNG export failed. Your image and settings are unchanged — try again.";
    return;
  }
  el("photoNote").textContent="PNG ready. Download requested.";
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);
  a.download="maskstride-mask.png";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
},"image/png");
try {
  vision=await loadVision();
  example();
  el("labControls").disabled=false;
  el("pickImage").onchange=choose;
  el("pickVideo").onchange=event=>{
    const file=event.target.files[0];
    if(file) startMedia(file);
  };
  el("camera").onclick=()=>startMedia(null);
  el("endStream").onclick=stopSource;
  el("videoPlay").onclick=async()=>{
    const v=movie;
    if (!v || stream) return;
    cancelAnimationFrame(frameRequest);
    if(v.paused) {
      try {await v.play()} catch {if(v===movie)stopSource();return}
      if(v!==movie)return;
      el("videoPlay").textContent="Pause video";
      sourceStatus("Local video · Camera off");
      frameRequest=requestAnimationFrame(mediaFrame);
    } else {
      v.pause();
      el("videoPlay").textContent="Resume video";
      sourceStatus("Paused · Camera off");
    }
  };
  el("restore").onclick=example;
  el("cutoff").oninput=()=>{el("autoCut").checked=false;refresh()};
  for(const id of ["autoCut","cleanMask","invertMask","showContours"]) el(id).onchange=refresh;
} catch {el("photoNote").textContent="This tool requires WebAssembly SIMD. Try a current browser."}
