// Regression: actual HTML script order must not replace canonical settings handlers.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const read = p => fs.readFileSync(p, 'utf8');
const clone = x => JSON.parse(JSON.stringify(x));
async function run() {
    const App = { settingsPage: 'addons', applyTheme(){}, navTo(){}, renderHero(){}, renderContinueWatching(){}, renderDetails(){}, renderStreams(){}, playStreamAt(){}, backHeader(){return '';}, maskAddonUrl(){return 'masked';}, esc(v){return String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');} };
    let owner = 'guest', profile = 'p1', records = [], choice = true, savesFail = false, confirms = 0, statuses = [], tombs = [], refresh;
    const addon = {uid:'example::https://example.invalid/manifest.json',id:'example',name:'Example',manifestUrl:'https://example.invalid/manifest.json',addedAt:1,enabled:true,configurable:false};
    const Storage = { _ownerSuffix:()=>owner, getActiveProfileId:()=>profile, getAddonOwnerId:()=>profile, getAddons:()=>clone(records), saveAddons(list){if(savesFail)return false;records=clone(list);return true;}, getSettings:()=>({epDesign:'minimal',subtitleSize:20}) };
    const Addons = { fetchManifest:()=>new Promise(r=>{refresh=r;}) };
    const UI = {confirm:async()=>{confirms++;return typeof choice==='function'?choice():choice;}};
    const Sync = {recordDeleted:(...args)=>tombs.push(args)};
    const window = {}, document = {readyState:'loading',addEventListener(){}};
    const con = {warn(...args){throw Error('Startup patch error: '+args.map(String).join(' '));}};
    const html = read('index.html');
    const order = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m=>m[1]).filter(p=>['js/app/settings.js','js/app/addon-manager.js','js/enhancements.js'].includes(p));
    assert.deepEqual(order,['js/app/settings.js','js/app/addon-manager.js','js/enhancements.js']);
    const keys = ['removeAddon','syncNowManual','sToggle','sSelect','sSlider'];
    const originals = {};
    for(const path of order){
        if(path==='js/enhancements.js') for(const key of keys) originals[key]=App[key];
        new Function('App','Storage','Addons','UI','Sync','window','document','console',read(path))(App,Storage,Addons,UI,Sync,window,document,con);
    }
    for(const key of keys) assert.equal(App[key],originals[key],key+' was replaced at startup');
    assert.equal(App._gaPlusInstalled,true);
    window.GAnimePlus.installPatches();
    for(const key of keys) assert.equal(App[key],originals[key]);
    console.log('PASS startup preserves canonical addon and settings handlers');
    App.openSettingsPage=()=>{};App.renderSettings=()=>{};App.addonStatus=m=>statuses.push(m);
    const click = async () => {
        const markup=App.pageAddons();
        const match=markup.match(/title="Remove"[^>]*onclick="(App\.removeAddon\(0\))"/);
        assert.ok(match,'generated Remove handler missing');
        await new Function('App','return '+match[1])(App);
    };
    records=[clone(addon)];choice=true;await click();
    assert.equal(confirms,1);assert.equal(records.length,0);assert.deepEqual(tombs,[['addons','p1',addon.manifestUrl]]);
    assert.ok(statuses.includes('Add-on removed.'));
    console.log('PASS generated numeric Remove click confirms and deletes with tombstone');
    records=[clone(addon)];choice=false;await click();assert.equal(records.length,1);assert.equal(tombs.length,1);
    choice=true;savesFail=true;await click();assert.equal(records.length,1);assert.equal(tombs.length,1);savesFail=false;
    console.log('PASS cancel and failed storage write preserve addon');
    records=[clone(addon)];let resolve;choice=()=>new Promise(r=>{resolve=r;});const pending=click();owner='other';resolve(true);await pending;
    assert.equal(records.length,1);assert.equal(tombs.length,1);owner='guest';choice=true;
    console.log('PASS account change during confirmation prevents stale deletion');
    records=[clone(addon)];App.pageAddons();const pendingRefresh=App.refreshAddon(0);await click();refresh({...addon,name:'Stale'});await pendingRefresh;assert.equal(records.length,0);assert.equal(tombs.length,2);
    console.log('PASS pending refresh cannot resurrect a deleted addon after startup');
    let layout;const markup=App.sSelect('epDesign','Episode layout',[['minimal','Grid'],['list','List']],'Choose layout',{value:'minimal',onChange:v=>{layout=v;}});
    assert.ok(markup.includes('mh-settings-select-btn'));App.openSettingSelect(null,'epDesign');assert.equal(layout,'list');
    assert.ok(App.sToggle('subtitleBold','Bold').includes('data-setting-key'));
    assert.ok(App.sSlider('subtitleSize','Size',10,36,'px','',0.5).includes('step="0.5"'));
    console.log('PASS settings retain custom select callback and modern controls');
}
run().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
