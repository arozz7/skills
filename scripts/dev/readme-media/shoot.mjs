// Takes the README screenshots of CodeBlue from the made-up "Acme Shop" sample (never a real project).
// Usage (from the repo root), with Chrome or Edge installed and Node 22+:
//   node scripts/dev/readme-media/gen-demo.mjs <tmp>/acme-shop
//   node skills/codeblue/scripts/codeblue.mjs scan <tmp>/acme-shop --out <tmp>/out
//   node scripts/dev/readme-media/shoot.mjs <tmp>/out <tmp>/shots
//   python scripts/dev/readme-media/mkgif.py <tmp>/shots docs/img/codeblue-tour.gif
// then copy the wanted PNGs to docs/img/codeblue-*.png. Review every image for private data before committing.
import { withPage } from '../../../skills/codeblue/scripts/lib/cdp.mjs';
import { findBrowser } from '../../../skills/codeblue/scripts/lib/uitest.mjs';
const out = process.argv[2], dir = process.argv[3];
const comp = "BP.nodes.find(n=>n.kind==='comp'&&/services/.test(n.label))";
const file = "BP.nodes.find(n=>n.kind==='file'&&/orderService\\.ts$/.test(n.id))";
const steps = [
  ['architecture', "go({view:'architecture',scope:null})"],
  ['architecture-hover', "highlight(" + comp + ".id)"],
  ['module', "go({view:'module',scope:" + comp + ".id}); select(" + file + ")"],
  ['trace', "go({view:'trace',scope:" + file + ".id}); select(" + file + ")"],
  ['state-machine', "go({view:'state',scope:BP.nodes.find(n=>n.kind==='fsm').id})"],
  ['changes', "go({view:'changes',scope:null})"],
  ['erd', "go({view:'erd',scope:null})"],
  ['story-builder', "go({view:'module',scope:" + comp + ".id}); startBuilder(null," + file + "); select(BP.nodes.find(n=>n.kind==='file'&&/paymentService\\.ts$/.test(n.id))); addBuilderStep(); BUILD.story.title='How an order gets paid'; BUILD.story.steps[0].text='Orders are placed and move through the order states here.'; BUILD.story.steps[1].text='Payment marks the order paid, then notifies the customer.'; drawBuilder();"],
];
await withPage(findBrowser(), 'file:///' + out + '/.codeblue/index.html', async p => {
  await p.waitFor("document.body.dataset.ready==='1'");
  let i = 0;
  for (const [name, js] of steps) { await p.evaluate(js); await p.sleep(900); await p.evaluate("document.getElementById('toast').classList.remove('on')"); await p.sleep(350); await p.screenshot(dir + '/' + String(++i).padStart(2, '0') + '-' + name + '.png'); }
}, { width: 1440, height: 860 });
