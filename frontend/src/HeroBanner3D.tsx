import {useEffect,useRef} from 'react'

type Vec3=[number,number,number]
type Tri=[number,number,number]

function norm(v:Vec3):Vec3{
  const len=Math.hypot(v[0],v[1],v[2])||1
  return [v[0]/len,v[1]/len,v[2]/len]
}

function buildIcosphere():{verts:Vec3[];faces:Tri[]}{
  const t=(1+Math.sqrt(5))/2
  const base:Vec3[]=[
    [-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],
    [0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],
    [t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]
  ].map(v=>norm(v as Vec3))
  const seed:Tri[]=[
    [0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],
    [1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
    [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],
    [4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]
  ]
  const verts=[...base]
  const midCache=new Map<string,number>()
  const midpoint=(a:number,b:number)=>{
    const key=a<b?`${a}:${b}`:`${b}:${a}`
    const hit=midCache.get(key)
    if(hit!==undefined)return hit
    const v=norm([(verts[a][0]+verts[b][0])/2,(verts[a][1]+verts[b][1])/2,(verts[a][2]+verts[b][2])/2])
    const idx=verts.push(v)-1
    midCache.set(key,idx)
    return idx
  }
  const faces:Tri[]=[]
  for(const [a,b,c] of seed){
    const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a)
    faces.push([a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca])
  }
  return {verts,faces}
}

const ICO=buildIcosphere()
const OCTA_VERTS:Vec3[]=[[0,1,0],[1,0,0],[0,0,1],[-1,0,0],[0,0,-1],[0,-1,0]]
const OCTA_EDGES:[number,number][]=[[0,1],[0,2],[0,3],[0,4],[5,1],[5,2],[5,3],[5,4],[1,2],[2,3],[3,4],[4,1]]
const PARTICLES=Array.from({length:52},(_,i)=>{
  const phi=(i*2.399963)%(Math.PI*2)
  const r=1.18+(i%7)*0.16
  const y=((i%11)-5)*0.19
  return {phi,r,y,speed:0.22+(i%5)*0.07,size:1.2+(i%3)*0.7,tone:i%9===0?'emerald':i%7===0?'indigo':'cyan'}
})

function rotate(v:Vec3,rx:number,ry:number,rz=0):Vec3{
  const [x0,y0,z0]=v
  const cy=Math.cos(ry),sy=Math.sin(ry)
  const x1=x0*cy+z0*sy, z1=-x0*sy+z0*cy
  const cx=Math.cos(rx),sx=Math.sin(rx)
  const y2=y0*cx-z1*sx, z2=y0*sx+z1*cx
  if(!rz)return [x1,y2,z2]
  const cz=Math.cos(rz),sz=Math.sin(rz)
  return [x1*cz-y2*sz,x1*sz+y2*cz,z2]
}

export function HeroBanner3D({reducedMotion,pointer}:{reducedMotion:boolean;pointer:{x:number;y:number}}){
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const pointerRef=useRef(pointer)
  pointerRef.current=pointer

  useEffect(()=>{
    const canvas=canvasRef.current
    if(!canvas)return
    const ctx=canvas.getContext('2d')
    if(!ctx)return

    let width=0,height=0,dpr=1,raf=0
    const smooth={x:0,y:0}
    const resize=()=>{
      const rect=canvas.getBoundingClientRect()
      dpr=Math.min(window.devicePixelRatio||1,2)
      width=Math.max(1,rect.width)
      height=Math.max(1,rect.height)
      canvas.width=Math.round(width*dpr)
      canvas.height=Math.round(height*dpr)
    }
    resize()
    const observer=new ResizeObserver(resize)
    observer.observe(canvas)

    const light=norm([-0.55,-0.5,0.68])
    const start=performance.now()

    const render=(now:number)=>{
      const t=reducedMotion?1.15:(now-start)*0.001
      smooth.x+=(pointerRef.current.x-smooth.x)*0.06
      smooth.y+=(pointerRef.current.y-smooth.y)*0.06

      ctx.setTransform(dpr,0,0,dpr,0,0)
      ctx.clearRect(0,0,width,height)

      const compact=width<680
      const cx=compact?width*0.72:width*0.775
      const cy=compact?height*0.52:height*0.5
      const scale=Math.min(width,height)*(compact?0.34:0.42)
      const fov=4.6

      // 1. Volumetric atmosphere behind 3D stage
      const aura=ctx.createRadialGradient(cx,cy,scale*0.1,cx,cy,scale*2.25)
      aura.addColorStop(0,'rgba(56, 224, 238, 0.24)')
      aura.addColorStop(0.35,'rgba(36, 130, 214, 0.14)')
      aura.addColorStop(0.7,'rgba(16, 48, 96, 0.06)')
      aura.addColorStop(1,'rgba(5, 10, 20, 0)')
      ctx.fillStyle=aura
      ctx.fillRect(0,0,width,height)

      // 2. 3D Perspective Wave Terrain Mesh
      const cols=18, rows=9
      const grid:([number,number,number]|null)[][]=[]
      const camPitch=0.36+smooth.y*0.07
      const camYaw=smooth.x*0.12
      for(let r=0;r<=rows;r++){
        const rowPts:([number,number,number]|null)[]=[]
        const zDepth=1.4+r*0.52
        for(let c=0;c<=cols;c++){
          const gx=(c/cols-0.5)*7.4
          const wave=Math.sin(gx*1.15+t*1.2)*0.16+Math.cos(zDepth*1.45-t*1.5)*0.13
          const gy=1.18+wave
          const [rx,ry,rz]=rotate([gx,gy,zDepth],camPitch,camYaw)
          const persp=fov/(fov+rz+1.8)
          rowPts.push([cx*0.84+rx*scale*0.85*persp, cy+ry*scale*0.66*persp, rz])
        }
        grid.push(rowPts)
      }
      ctx.lineWidth=1
      for(let r=0;r<=rows;r++){
        const fade=Math.max(0.03,0.28*(1-r/rows))
        ctx.strokeStyle=`rgba(72, 206, 228, ${fade.toFixed(3)})`
        ctx.beginPath()
        for(let c=0;c<=cols;c++){
          const pt=grid[r][c]
          if(!pt)continue
          if(c===0)ctx.moveTo(pt[0],pt[1])
          else ctx.lineTo(pt[0],pt[1])
        }
        ctx.stroke()
      }
      for(let c=0;c<=cols;c++){
        ctx.beginPath()
        for(let r=0;r<=rows;r++){
          const pt=grid[r][c]
          if(!pt)continue
          if(r===0)ctx.moveTo(pt[0],pt[1])
          else ctx.lineTo(pt[0],pt[1])
        }
        ctx.strokeStyle='rgba(70, 148, 224, 0.12)'
        ctx.stroke()
      }

      // 3. Transform 3D Geodesic Textured Sphere
      const rxGlobe=0.28+smooth.y*0.26+Math.sin(t*0.4)*0.08
      const ryGlobe=t*0.32+smooth.x*0.35
      const transformed=ICO.verts.map(v=>{
        const p=rotate(v,rxGlobe,ryGlobe)
        const persp=fov/(fov-p[2])
        return {p,sx:cx+p[0]*scale*persp,sy:cy+p[1]*scale*persp,persp}
      })

      // Back-layer wireframe for 3D depth transparency
      ctx.lineWidth=0.75
      for(const [a,b,c] of ICO.faces){
        const va=transformed[a],vb=transformed[b],vc=transformed[c]
        const nz=(vb.p[0]-va.p[0])*(vc.p[1]-va.p[1])-(vb.p[1]-va.p[1])*(vc.p[0]-va.p[0])
        if(nz>=0){
          ctx.beginPath()
          ctx.moveTo(va.sx,va.sy);ctx.lineTo(vb.sx,vb.sy);ctx.lineTo(vc.sx,vc.sy);ctx.closePath()
          ctx.strokeStyle='rgba(58, 175, 206, 0.11)'
          ctx.stroke()
        }
      }

      // 4. Inner 3D Crystal Octahedral Core
      const innerScale=scale*0.46
      const innerPts=OCTA_VERTS.map(v=>{
        const p=rotate(v,-rxGlobe*1.1,-t*0.68+smooth.x*0.25,t*0.22)
        const persp=fov/(fov-p[2]*0.46)
        return [cx+p[0]*innerScale*persp,cy+p[1]*innerScale*persp] as [number,number]
      })
      const coreGlow=ctx.createRadialGradient(cx,cy,2,cx,cy,innerScale*1.25)
      coreGlow.addColorStop(0,'rgba(116, 252, 240, 0.42)')
      coreGlow.addColorStop(0.55,'rgba(53, 198, 224, 0.16)')
      coreGlow.addColorStop(1,'rgba(12, 40, 68, 0)')
      ctx.fillStyle=coreGlow
      ctx.beginPath();ctx.arc(cx,cy,innerScale*1.25,0,Math.PI*2);ctx.fill()

      ctx.strokeStyle='rgba(126, 248, 240, 0.72)'
      ctx.lineWidth=1.2
      for(const [i,j] of OCTA_EDGES){
        ctx.beginPath()
        ctx.moveTo(innerPts[i][0],innerPts[i][1])
        ctx.lineTo(innerPts[j][0],innerPts[j][1])
        ctx.stroke()
      }

      // 5. Front-shaded Textured Geodesic Facets
      const frontFaces:{a:number;b:number;c:number;z:number;lit:number;scan:number}[]=[]
      for(const [a,b,c] of ICO.faces){
        const va=transformed[a],vb=transformed[b],vc=transformed[c]
        const ux=vb.p[0]-va.p[0],uy=vb.p[1]-va.p[1],uz=vb.p[2]-va.p[2]
        const vx=vc.p[0]-va.p[0],vy=vc.p[1]-va.p[1],vz=vc.p[2]-va.p[2]
        const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx
        if(nz<0){
          const n=norm([nx,ny,nz])
          const diffuse=Math.max(0,n[0]*light[0]+n[1]*light[1]+n[2]*light[2])
          const zAvg=(va.p[2]+vb.p[2]+vc.p[2])/3
          const yAvg=(va.p[1]+vb.p[1]+vc.p[1])/3
          const scanWave=Math.max(0,1-Math.abs(yAvg-Math.sin(t*1.15)*0.85)*2.4)
          frontFaces.push({a,b,c,z:zAvg,lit:diffuse,scan:scanWave})
        }
      }
      frontFaces.sort((p,q)=>p.z-q.z)

      for(const face of frontFaces){
        const va=transformed[face.a],vb=transformed[face.b],vc=transformed[face.c]
        const fillAlpha=0.05+face.lit*0.16+face.scan*0.12
        const edgeAlpha=0.22+face.lit*0.42+face.scan*0.35
        ctx.beginPath()
        ctx.moveTo(va.sx,va.sy);ctx.lineTo(vb.sx,vb.sy);ctx.lineTo(vc.sx,vc.sy);ctx.closePath()
        ctx.fillStyle=`rgba(${Math.round(28+face.lit*46+face.scan*40)}, ${Math.round(145+face.lit*78+face.scan*45)}, ${Math.round(196+face.lit*48)}, ${fillAlpha.toFixed(3)})`
        ctx.fill()
        ctx.strokeStyle=`rgba(102, 232, 240, ${edgeAlpha.toFixed(3)})`
        ctx.lineWidth=1
        ctx.stroke()

        // Procedural micro-texture node at centroid of bright facets
        if(face.lit>0.48||face.scan>0.45){
          const mx=(va.sx+vb.sx+vc.sx)/3, my=(va.sy+vb.sy+vc.sy)/3
          ctx.fillStyle=`rgba(165, 252, 248, ${(0.28+face.scan*0.55).toFixed(3)})`
          ctx.beginPath();ctx.arc(mx,my,1.45,0,Math.PI*2);ctx.fill()
        }
      }

      // 6. 3D Tilted Orbital Telemetry Rings
      const rings=[
        {radius:1.28,rx:1.05+smooth.y*0.2,ry:0.32,rz:t*0.24,color:'rgba(89, 224, 230, 0.45)',dash:[] as number[]},
        {radius:1.48,rx:-0.82+smooth.y*0.15,ry:0.55,rz:-t*0.18,color:'rgba(106, 147, 253, 0.34)',dash:[6,6]},
        {radius:1.66,rx:0.42,ry:-0.72+smooth.x*0.2,rz:t*0.12,color:'rgba(91, 214, 169, 0.28)',dash:[3,8]}
      ]
      for(const ring of rings){
        ctx.save()
        ctx.setLineDash(ring.dash)
        ctx.strokeStyle=ring.color
        ctx.lineWidth=1.15
        ctx.beginPath()
        const steps=56
        for(let i=0;i<=steps;i++){
          const ang=(i/steps)*Math.PI*2
          const pt=rotate([Math.cos(ang)*ring.radius,0,Math.sin(ang)*ring.radius],ring.rx,ring.ry,ring.rz)
          const persp=fov/(fov-pt[2])
          const px=cx+pt[0]*scale*persp, py=cy+pt[1]*scale*persp
          if(i===0)ctx.moveTo(px,py)
          else ctx.lineTo(px,py)
        }
        ctx.stroke()
        ctx.restore()
      }

      // 7. Depth-sorted 3D Orbiting Data Packets
      const nodes=PARTICLES.map(pt=>{
        const ang=pt.phi+t*pt.speed
        const pos=rotate([Math.cos(ang)*pt.r,pt.y,Math.sin(ang)*pt.r],0.22+smooth.y*0.2,smooth.x*0.28)
        const persp=fov/(fov-pos[2])
        return {
          sx:cx+pos[0]*scale*persp,
          sy:cy+pos[1]*scale*persp,
          z:pos[2],
          r:pt.size*persp,
          tone:pt.tone
        }
      }).sort((a,b)=>a.z-b.z)

      for(const node of nodes){
        const depthAlpha=Math.max(0.18,Math.min(0.95,0.52+node.z*0.35))
        ctx.fillStyle=node.tone==='emerald'
          ?`rgba(91, 214, 169, ${depthAlpha.toFixed(3)})`
          :node.tone==='indigo'
            ?`rgba(122, 162, 255, ${depthAlpha.toFixed(3)})`
            :`rgba(112, 240, 246, ${depthAlpha.toFixed(3)})`
        ctx.beginPath()
        ctx.arc(node.sx,node.sy,Math.max(0.9,node.r),0,Math.PI*2)
        ctx.fill()
      }

      if(!reducedMotion)raf=window.requestAnimationFrame(render)
    }

    if(reducedMotion){
      render(start)
    }else{
      raf=window.requestAnimationFrame(render)
    }
    return ()=>{
      observer.disconnect()
      if(raf)window.cancelAnimationFrame(raf)
    }
  },[reducedMotion])

  return <canvas ref={canvasRef} className="hero-3d-canvas" aria-hidden="true"/>
}
