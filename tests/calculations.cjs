const assert = require("node:assert/strict");
const {checkoutTotal, footprintCells, openingCells} = require("../js/calculations.js");
const prices = {deliveryPrice:1990,freeFrom:50000};
assert.deepEqual(checkoutTotal({...prices,subtotal:40000,floor:3,elevator:false,assembly:false,lines:[]}),
  {delivery:1990,lifting:300,assembly:0,total:42290});
assert.deepEqual(checkoutTotal({...prices,subtotal:50000,floor:2,elevator:true,assembly:true,lines:[{price:10000,qty:1}]}),
  {delivery:0,lifting:0,assembly:1500,total:51500});
assert.equal(checkoutTotal({...prices,subtotal:0,floor:0,lines:[]}).total,0);
assert.equal(checkoutTotal({...prices,subtotal:40010,floor:1,assembly:true,lines:[{price:20005,qty:2}]}).assembly,4002);
const product = {width:50,depth:25};
assert.deepEqual(footprintCells({x:0,y:0,rotated:false},product),["0,0","1,0"]);
assert.deepEqual(footprintCells({x:1,y:1,rotated:true},product),["1,1","1,2"]);
assert.deepEqual(footprintCells({x:0,y:0},{width:26,depth:26}),["0,0","1,0","0,1","1,1"]);
assert.deepEqual([...openingCells({width:300,length:300,interior:{openings:[{wall:"right",offset:24,width:50}]}})],["11,0","11,1","11,2"]);
console.log("8 JS checks passed");
