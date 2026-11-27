const assert = require('node:assert/strict');
global.window = {};
require('../web/directory.js');
const d = window.PlannerDirectory;
d.update([{account:'one',label:'Team Member'},{account:'two',label:'Team Member'},
          {account:'lead',label:'Project Lead'}], {owner:'lead',two:'one',unknown:'missing'});
assert.equal(d.key('TEAM MEMBER'),'team member');
assert.equal(d.key(' Project Lead '),'lead');
assert.equal(d.key('TWO'),'two');
assert.equal(d.label('Owner'),'Project Lead');
assert.equal(d.label('unknown'),undefined);
d.update([],{}); assert.equal(d.key('owner'),'owner');
console.log('Directory and configured aliases passed');
