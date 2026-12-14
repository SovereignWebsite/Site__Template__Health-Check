import {test} from 'node:test';
import assert from 'node:assert/strict';
import {frame,project,pick} from '../site/js/twin-mesh.mjs';

test('rotation has partial edge coverage without a white rim or stale pixels',()=>{
  const start=frame(0);
  for(const angle of [0,45,90,180,235.5,236,270,359]){
    const pixels=frame(angle);
    let edge=0,solid=0;
    for(let i=3;i<pixels.length;i+=4){
      if(pixels[i]===255)solid++;
      else if(pixels[i]){
        edge++;
        assert.ok(pixels[i-3]<200 && pixels[i-1]>=110);
      }
    }
    assert.ok(edge>500 && solid>30000);
    for(const {id,p} of project(angle))assert.equal(pick(project(angle),p[0],p[1]),id);
  }
  assert.ok(Buffer.from(frame(360)).equals(Buffer.from(start)));
});

test('nine adult presets keep the same selectable regions on the actual surface',()=>{
  const silhouettes=new Set();
  for(const shape of ['neutral','female','male'])for(const size of ['smaller','regular','larger']){
    const seen=new Set();
    for(const angle of [0,180,236,90]){
      const pixels=frame(angle,1,shape,size);
      if(angle===0)silhouettes.add(pixels.reduce((n,v,i)=>i%4===3?n+v:n,0));
      for(const inside of [false,true]){
        const hits=project(angle,inside,shape,size);
        for(const {id,p:[x,y]} of hits){
          seen.add(id);
          assert.equal(pick(hits,x,y),id);
          assert.ok(pixels[4*(Math.floor(y)*300+Math.floor(x))+3]>0,shape+' '+size+' '+angle+' '+id);
          if(id==='right_knee' && angle%180===0)assert.equal(x<150,angle===0);
        }
      }
    }
    assert.equal(seen.size,25);
  }
  assert.equal(silhouettes.size,9);
});

test('a selected knee remains the hit target even when seen in profile',()=>{
  for(const side of ['left_knee','right_knee'])for(let angle=0;angle<360;angle+=3){
    const pts=project(angle,false,'neutral','regular',side);
    const [x,y]=pts.find(p=>p.id===side).p;
    assert.equal(pick(pts,x,y),side);
  }
});
