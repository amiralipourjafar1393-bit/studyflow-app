'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const baseUrl=process.env.STUDYFLOW_TEST_URL||'http://127.0.0.1:8765/index.html';
const outputDir=path.join(process.cwd(),'test-results');
fs.mkdirSync(outputDir,{recursive:true});
const groups=[
 {mode:'mobile',label:'گوشی',width:390,height:844,isMobile:true,hasTouch:true},
 {mode:'desktop',label:'لپ‌تاپ',width:1440,height:900,isMobile:false,hasTouch:false},
 {mode:'tablet',label:'تبلت',width:1024,height:768,isMobile:true,hasTouch:true}
];
async function fixture(page){
 return page.evaluate(()=>{
  const key='studyflow-pro-v2',s=JSON.parse(localStorage.getItem(key)||'{}');
  s.courses=Array.isArray(s.courses)?s.courses:[];
  let c=s.courses.find(x=>x&&x.active!==false&&!x.hiddenFromCourseList);
  if(!c){c={id:'regression-course',name:'درس آزمایشی',grade:'8',track:'general',active:true,source:'custom',progress:0,created:Date.now()};s.courses.push(c)}
  const base=new Date();base.setHours(12,0,0,0);
  const d=n=>{const x=new Date(base);x.setDate(x.getDate()+n);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')};
  s.tasks=[
   {id:'test-done-today',title:'تکلیف انجام‌شده امروز آزمایشی',courseId:c.id,due:d(0),done:true,created:Date.now()-3000,priority:'عادی'},
   {id:'test-open-today',title:'تکلیف باز امروز آزمایشی',courseId:c.id,due:d(0),done:false,created:Date.now()-2000,priority:'متوسط'},
   {id:'test-done-yesterday',title:'تکلیف انجام‌شده دیروز آزمایشی',courseId:c.id,due:d(-1),done:false,status:'completed',created:Date.now()-1000,priority:'عادی'}
  ];
  s.exams=[{id:'test-review-exam',courseId:c.id,date:d(5),topic:'محدوده آزمون آزمایشی',displayName:'امتحان آزمایشی',ready:15,created:Date.now()}];
  s.profile={...(s.profile||{}),grade:'8',track:'general',setupDone:true,goal:60};
  localStorage.setItem(key,JSON.stringify(s));
  return {today:d(0),yesterday:d(-1)};
 });
}
async function pageTo(p,name){
 await p.evaluate(n=>{const e=[...document.querySelectorAll('[data-page]')].find(x=>x.dataset.page===n);if(!e)throw new Error('missing page button '+n);e.click()},name);
 await p.waitForSelector('#page-'+name+'.active');
}
async function pass(browser,g,n){
 const ctx=await browser.newContext({viewport:{width:g.width,height:g.height},isMobile:g.isMobile,hasTouch:g.hasTouch,deviceScaleFactor:g.isMobile?2:1,serviceWorkers:'block'});
 await ctx.addInitScript(()=>{
  window.StudyFlowNativeApp=true;
  Object.defineProperty(window,'Capacitor',{configurable:true,value:{isNativePlatform:()=>true,getPlatform:()=>'android'}});
 });
 const p=await ctx.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 try{
  await p.goto(baseUrl,{waitUntil:'domcontentloaded'});await p.waitForSelector('#todayDate',{state:'attached',timeout:15000});
  await p.waitForFunction(m=>document.documentElement.dataset.deviceMode===m,g.mode,{timeout:10000});
  const box=await p.evaluate(()=>({w:document.documentElement.clientWidth,sw:document.documentElement.scrollWidth,pages:document.querySelectorAll('section.page').length}));
  assert.ok(box.pages>5&&box.sw<=box.w+12,'initial responsive layout overflow: '+JSON.stringify(box));
  const dates=await fixture(p);await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#todayDate',{state:'attached'});

  await pageTo(p,'settings');
  assert.equal(await p.evaluate(()=>window.StudyFlowNativeApp),true,'native app marker must be present');
  assert.match(await p.locator('#installAppBtn').innerText(),/از قبل نصب شده/);
  assert.match(await p.locator('#installAppHint').innerText(),/از قبل روی این دستگاه نصب شده/);
  await p.locator('#installAppBtn').click();await p.waitForFunction(()=>document.querySelector('#toast')?.classList.contains('show'));
  assert.match(await p.locator('#toast').innerText(),/از قبل روی این دستگاه نصب شده است/);

  await pageTo(p,'planner');
  await p.evaluate(d=>{const e=document.querySelector('[data-action="planner-select-date"][data-date="'+d+'"]');if(!e)throw new Error('today cell missing');e.click()},dates.today);
  await p.waitForFunction(()=>document.querySelector('#plannerDayTasks')?.innerText.includes('تکلیف باز امروز آزمایشی'));
  let text=await p.locator('#plannerDayTasks').innerText();
  assert.match(text,/تکلیف باز امروز آزمایشی/);
  assert.doesNotMatch(text,/تکلیف انجام‌شده امروز آزمایشی|تکلیف انجام‌شده دیروز آزمایشی/);
  const todayMark=p.locator('[data-action="planner-select-date"][data-date="'+dates.today+'"] .planner-day-count.task');
  const yesterdayMark=p.locator('[data-action="planner-select-date"][data-date="'+dates.yesterday+'"] .planner-day-count.task');
  assert.equal(await todayMark.count(),1);assert.equal(await yesterdayMark.count(),0);
  await p.locator('#plannerDayTasks [data-action="toggle-task"][data-id="test-open-today"]').click();
  await p.waitForFunction(()=>!document.querySelector('#plannerDayTasks')?.innerText.includes('تکلیف باز امروز آزمایشی'));
  assert.equal(await todayMark.count(),0);

  await pageTo(p,'exams');
  const plan=p.locator('[data-action="exam-plan"][data-id="test-review-exam"]');
  await plan.waitFor({state:'visible',timeout:10000});await plan.click();
  await p.locator('#modalBackdrop.show').waitFor({state:'visible'});
  await p.locator('#modalBody input[name="count"]').fill('3');await p.locator('#modalSubmit').click();
  await p.waitForTimeout(300);
  const reviewTransition=await p.evaluate(()=>{
   const saved=JSON.parse(localStorage.getItem('studyflow-pro-v2')||'{}');
   return {
    modalOpen:!!document.querySelector('#modalBackdrop')?.classList.contains('show'),
    activePages:[...document.querySelectorAll('section.page.active')].map(x=>x.id),
    reviewCount:(saved.tasks||[]).filter(x=>x.note==='برنامه مرور خودکار برای امتحان').length,
    toast:document.querySelector('#toast')?.innerText||''
   };
  });
  assert.equal(reviewTransition.reviewCount,3,'review tasks were not stored: '+JSON.stringify(reviewTransition)+'; page errors: '+errors.join(' | '));
  assert.equal(reviewTransition.modalOpen,false,'review modal remained open: '+JSON.stringify(reviewTransition)+'; page errors: '+errors.join(' | '));
  assert.ok(reviewTransition.activePages.includes('page-tasks'),'tasks page not activated: '+JSON.stringify(reviewTransition)+'; page errors: '+errors.join(' | '));

  await pageTo(p,'home');
  await p.evaluate(()=>{const e=[...document.querySelectorAll('[data-action="new-task"]')].find(x=>x.getClientRects().length);if(!e)throw new Error('new task button missing');e.click()});
  await p.locator('#modalBackdrop.show').waitFor({state:'visible'});
  await p.locator('#modalBody input[name="title"]').fill('تکلیف فرم آزمایشی');
  const select=p.locator('#modalBody select[name="courseId"]');
  const value=await select.locator('option').evaluateAll(xs=>xs.find(x=>x.value)?.value||'');
  assert.ok(value,'course field is empty');await select.selectOption(value);await p.locator('#modalSubmit').click();
  await p.waitForFunction(()=>!document.querySelector('#modalBackdrop')?.classList.contains('show'));
  assert.equal(await p.evaluate(()=>(JSON.parse(localStorage.getItem('studyflow-pro-v2')||'{}').tasks||[]).some(x=>x.title==='تکلیف فرم آزمایشی')),true);

  for(const name of ['home','school','time','planner','tasks','exams','quiz','settings']){
   await pageTo(p,name);
   const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+12);
   assert.equal(overflow,false,'horizontal overflow in '+name);
   if(name==='school'){
    const alignment=await p.locator('.school-auto-date-status>.pill').evaluate(el=>{
     const badge=el.getBoundingClientRect(),row=el.parentElement.getBoundingClientRect();
     return Math.abs((badge.left+badge.width/2)-(row.left+row.width/2));
    });
    assert.ok(alignment<2,'school auto-update badge is not centered; horizontal offset: '+alignment+'px');
    await p.screenshot({path:path.join(outputDir,g.mode+'-pass-'+n+'-school.png'),fullPage:true,animations:'disabled'});
   }
   if(name==='home'||name==='planner')await p.screenshot({path:path.join(outputDir,g.mode+'-pass-'+n+'-'+name+'.png'),fullPage:true,animations:'disabled'});
  }
  assert.deepEqual(errors,[],'JavaScript errors: '+errors.join(' | '));
  console.log('PASS '+g.label+' / '+n+' / '+g.width+'x'+g.height);
 }finally{await ctx.close()}
}
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
  let total=0;for(const g of groups)for(let n=1;n<=3;n++){await pass(browser,g,n);total++}
  assert.equal(total,9);console.log('Nine responsive passes succeeded.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
