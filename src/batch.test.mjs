import test from 'node:test';
import assert from 'node:assert/strict';
import {mapStats,seedPicker} from './batch.mjs';
const n=(_time,_type,_lineIndex,_lineLayer,_cutDirection)=>({_time,_type,_lineIndex,_lineLayer,_cutDirection});
test('a simultaneous red and blue pair is not a multi; a red stack is one swing',()=>{
 const s=mapStats([n(0,0,0,0,1),n(0,1,3,2,0),n(1,0,0,1,0),n(1,0,0,2,0),n(1,1,3,0,1),n(2,1,3,2,0)],120,16);
 assert.deepEqual(s,{linear:3/5,multi:1/5,ratio:1,top:3/6,middle:1/6,bottom:2/6});
});test('sliders use NJS, direction and which hand swung',()=>{
 const chart=[n(0,0,1,2,1),n(.1,0,1,1,1),n(.5,1,3,0,0)];
 assert.equal(mapStats(chart,120,18).multi,.5);
 assert.equal(mapStats(chart,120,30).multi,0);
 assert.equal(mapStats(chart,120,18).ratio,2);
 chart[1]._cutDirection=0;assert.equal(mapStats(chart,120,18).multi,0);
});
test('after a break in the line, the first match restarts the run',()=>{
 const notes=[n(0,0,1,0,1),n(1,0,2,2,0),n(2,0,2,0,1),n(3,0,2,2,0)];
 const s=mapStats(notes,120,12);assert.equal(s.linear,.25);assert.equal(s.ratio,Infinity);
 assert.equal(mapStats([],120,12).ratio,null);
});
test('random seeds reserve the entire ranked take range including uint32 wraparound',()=>{
 const samples=[4294967295,0,4294967294,77,77,78,999];
 const next=seedPicker(2,()=>samples.shift());
 assert.deepEqual([next(),next(),next()],[4294967295,77,999]);
});
