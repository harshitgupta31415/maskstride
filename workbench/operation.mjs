import {loadVision} from '../vision.mjs'
async function load(url){
  const response=await fetch(url)
  if(!response.ok)throw Error('Cannot load the library')
  return response.arrayBuffer()
}

export async function execute(input,read=load){
  const bytes=await read(new URL('../maskstride.wasm',import.meta.url))
  const api=await loadVision(bytes)
  let source=input.source
  if(!source){
    const width=320,height=180,data=new Uint8ClampedArray(width*height*4)
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const v=(x-83)**2+(y-90)**2<42**2?245:x>166&&x<266&&y>60&&y<120?176:22
      data.set([v,v,v,255],4*(y*width+x))
    }
    source={data,width,height}
  }
  const gray=api.cvtColor(source,api.COLOR_RGBA2GRAY)
  const mode=(input.auto==='auto'?api.THRESH_OTSU:0)|(input.polarity==='dark'?api.THRESH_BINARY_INV:0)
  const [cutoff,mask]=api.threshold(gray,input.auto==='auto'?0:input.cut,255,mode)
  const items=api.measureComponents(mask,8)
  const rows=items.filter(x=>x.area>=input.min).map(({id,area,box,centroid})=>({
    id,area,x:box[0],y:box[1],width:box[2],height:box[3],cx:+centroid[0].toFixed(3),cy:+centroid[1].toFixed(3)
  }))
  const rgba=new Uint8ClampedArray(mask.data.length*4)
  mask.data.forEach((v,i)=>{rgba[4*i]=rgba[4*i+1]=rgba[4*i+2]=v;rgba[4*i+3]=255})
  return {stats:{Cutoff:cutoff,Detected:items.length,Retained:rows.length},rows,
    picture:{width:mask.width,height:mask.height,rgba},report:{width:mask.width,height:mask.height,cutoff,objects:rows},
    message:(input.source?'':'Sample shapes. ')+'Coordinates start at the top left. White pixels are foreground.'}
}
