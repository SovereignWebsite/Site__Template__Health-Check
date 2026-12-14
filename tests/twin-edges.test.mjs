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
