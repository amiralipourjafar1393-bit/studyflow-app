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
  const key=window.StudyFlowStorageKey;if(!key)throw new Error('scoped storage key is missing');const s=JSON.parse(localStorage.getItem(key)||'{}');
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
async function verifyStorageIsolation(browser,g,n){
 const ctx=await browser.newContext({viewport:{width:g.width,height:g.height},serviceWorkers:'block'});
 const modes=['web','pwa','native'];
 const pages=[];
 try{
  for(const mode of modes){
   const p=await ctx.newPage();
   await p.addInitScript(value=>{
    if(!localStorage.getItem('studyflow-pro-v2')){
     localStorage.setItem('studyflow-pro-v2',JSON.stringify({version:6,migrationProbe:'legacy-data-preserved',profile:{grade:'8',track:'general',setupDone:true}}));
    }
    if(value==='native')window.StudyFlowNativeApp=true;
    if(value==='pwa')Object.defineProperty(navigator,'standalone',{configurable:true,value:true});
   },mode);
   await p.goto(baseUrl,{waitUntil:'domcontentloaded'});
   await p.waitForSelector('#todayDate',{state:'attached',timeout:15000});
   const initial=await p.evaluate(()=>({
    context:window.StudyFlowStorageContext,
    key:window.StudyFlowStorageKey,
    seed:JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'null')?.migrationProbe,
    authKey:window.StudyFlowAuthStorageKey
   }));
   assert.equal(initial.context,mode,'storage context was detected incorrectly for '+mode);
   assert.equal(initial.key,'studyflow-pro-v2:'+mode,'unexpected storage key for '+mode);
   assert.equal(initial.seed,'legacy-data-preserved','legacy data was not preserved during one-time migration for '+mode);
   assert.equal(initial.authKey,'studyflow-ai-auth-v1:'+mode,'AI login storage is not scoped for '+mode);
   pages.push(p);
  }
  const keys=[];
  for(const p of pages){
   keys.push(await p.evaluate(()=>{
    const key=window.StudyFlowStorageKey;
    const value=JSON.parse(localStorage.getItem(key)||'{}');
    value.isolationProbe=window.StudyFlowStorageContext;
    localStorage.setItem(key,JSON.stringify(value));
    return key;
   }));
  }
  assert.equal(new Set(keys).size,3,'website, installed PWA, and Android app must have three separate storage keys');
  for(let i=0;i<pages.length;i++){
   const stored=await pages[i].evaluate(()=>({
    key:window.StudyFlowStorageKey,
    value:JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'null')?.isolationProbe||null
   }));
   assert.equal(stored.key,'studyflow-pro-v2:'+modes[i]);
   assert.equal(stored.value,modes[i],'the '+modes[i]+' app did not retain its own saved records');
  }
  for(let i=0;i<pages.length;i++){
   await pages[i].reload({waitUntil:'domcontentloaded'});
   const marker=await pages[i].evaluate(()=>({
    context:window.StudyFlowStorageContext,
    value:JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}').isolationProbe
   }));
   assert.equal(marker.context,modes[i]);
   assert.equal(marker.value,modes[i],'app state was not retained independently after reload');
  }
  await pageTo(pages[0],'settings');
  pages[0].on('dialog',dialog=>dialog.accept());
  await pages[0].locator('[data-action="reset"]').click();
  await pages[0].waitForFunction(()=>document.querySelector('#toast')?.classList.contains('show'));
  const ownAfterReset=await pages[0].evaluate(()=>JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}').isolationProbe||null);
  const otherAfterReset=[];
  for(const p of pages.slice(1))otherAfterReset.push(await p.evaluate(()=>JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}').isolationProbe||null));
  assert.equal(ownAfterReset,null,'reset must clear only this environment’s records');
  assert.deepEqual(otherAfterReset,['pwa','native'],'reset in the website must not delete PWA or Android data');
  console.log('PASS storage isolation / '+g.label+' / '+n);
 }finally{await ctx.close()}
}
async function pageTo(p,name){
 await p.evaluate(n=>{const e=[...document.querySelectorAll('[data-page]')].find(x=>x.dataset.page===n);if(!e)throw new Error('missing page button '+n);e.click()},name);
 await p.waitForSelector('#page-'+name+'.active');
}
async function verifyEssayGradeNavigationWarning(browser,g){
 async function scenario(mode,submitForGrading){
  const ctx=await browser.newContext({viewport:{width:g.width,height:g.height},isMobile:g.isMobile,hasTouch:g.hasTouch,deviceScaleFactor:g.isMobile?2:1,serviceWorkers:'block'});
  await ctx.addInitScript(()=>{
   window.StudyFlowNativeApp=true;
   Object.defineProperty(window,'Capacitor',{configurable:true,value:{isNativePlatform:()=>true,getPlatform:()=>'android'}});
  });
  const page=await ctx.newPage(),pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(error.message));
  page.on('popup',popup=>popup.close().catch(()=>{}));
  try{
   await page.goto(baseUrl,{waitUntil:'domcontentloaded'});
   await page.waitForSelector('#todayDate',{state:'attached'});
   await page.waitForFunction(()=>typeof window.StudyFlowStorageKey==='string'&&window.StudyFlowStorageKey.length>0&&typeof window.StudyFlowStorageContext==='string');
   await page.evaluate(mode=>{
    const key=window.StudyFlowStorageKey,s=JSON.parse(localStorage.getItem(key)||'{}');
    s.courses=Array.isArray(s.courses)?s.courses:[];
    let course=s.courses.find(x=>x&&x.active!==false);
    if(!course){course={id:'essay-warning-course',name:'درس آزمون',grade:'8',track:'general',active:true,source:'custom'};s.courses.push(course)}
    const id='essay-warning-'+mode;
    s.questions=[{id,text:'سؤال آزمایشی برای بررسی هشدار خروج',type:mode,courseId:course.id,topic:'آزمایشی',maxPoints:5,rubric:'پاسخ دقیق و کامل',sampleAnswer:'پاسخ نمونه',options:mode==='mcq'?['گزینه الف','گزینه ب','گزینه پ','گزینه ت']:[],correct:0}];
    s.quizRun={ids:[id],answers:{[id]:mode==='essay'?'پاسخ آزمایشی':0},index:0,courseId:course.id,mode,packageId:null,startedAt:Date.now(),endsAt:Date.now()+600000,title:'آزمون آزمایشی'};
    localStorage.setItem(key,JSON.stringify(s));
   },mode);
   await page.reload({waitUntil:'domcontentloaded'});
   await page.waitForSelector('#todayDate',{state:'attached'});
   await page.waitForFunction(()=>typeof window.StudyFlowStorageKey==='string'&&window.StudyFlowStorageKey.length>0&&typeof window.StudyFlowStorageContext==='string');
   await page.waitForFunction(()=>{try{const saved=JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}');return Array.isArray(saved.questions)&&saved.questions.length===1&&Array.isArray(saved.quizRun?.ids)&&saved.quizRun.ids.length===1}catch{return false}},{timeout:10000});
   await pageTo(page,'quiz');
   await page.locator('#page-quiz.active #quizRunner [data-action="quiz-submit"]').waitFor({state:'visible',timeout:10000}).catch(async error=>{
    const diagnostic=await page.evaluate(()=>{
     let saved={};try{saved=JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}')}catch{}
     return {storageKey:window.StudyFlowStorageKey,context:window.StudyFlowStorageContext,quizRun:saved.quizRun,questionCount:saved.questions?.length,activePages:[...document.querySelectorAll('section.page.active')].map(x=>x.id),runner:document.querySelector('#quizRunner')?.innerHTML?.slice(0,1200)||''};
    });
    throw new Error('Quiz runner diagnostic: '+JSON.stringify(diagnostic)+'; page errors: '+pageErrors.join(' | ')+'; '+error.message);
   });
   if(submitForGrading){
    await page.locator('[data-action="quiz-submit"]').click();
    await page.waitForTimeout(120);
   }
   const unloadResult=await page.evaluate(()=>{
    const event=new Event('beforeunload',{cancelable:true});
    const dispatchAllowed=window.dispatchEvent(event);
    let saved={};try{saved=JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}')}catch{}
    return {defaultPrevented:event.defaultPrevented,dispatchAllowed,activePage:document.querySelector('#page-quiz')?.classList.contains('active'),mode:saved.quizRun?.mode,sentForGrading:saved.quizRun?.sentForGrading,button:!!document.querySelector('#page-quiz.active #quizRunner [data-action="quiz-submit"]')};
   });
   if(!unloadResult.defaultPrevented)throw new Error('beforeunload diagnostic: '+JSON.stringify(unloadResult)+'; page errors: '+pageErrors.join(' | '));
   return unloadResult.defaultPrevented;
  }finally{await ctx.close()}
 }
 assert.equal(await scenario('essay',false),true,'leaving an unfinished essay quiz normally must still show the save warning');
 assert.equal(await scenario('mcq',false),true,'leaving an unfinished multiple-choice quiz must still show the save warning');
 assert.equal(await scenario('essay',true),false,'moving from an essay quiz to its grading prompt must not show the unsaved-page warning');
 console.log('PASS essay grading navigation warning is bypassed only for grading');
}

async function verifyTimerCompletionAlerts(browser,g){
 const ctx=await browser.newContext({viewport:{width:g.width,height:g.height},serviceWorkers:'block'});
 try{
  const p=await ctx.newPage();
  await p.addInitScript(()=>{
   window.__studyFlowVibrationPatterns=[];
   window.__studyFlowToneFrequencies=[];
   Object.defineProperty(navigator,'vibrate',{configurable:true,value:pattern=>{window.__studyFlowVibrationPatterns.push(Array.isArray(pattern)?pattern.slice():pattern);return true}});
   class TestAudioContext{
    constructor(){this.state='running';this.currentTime=0;this.destination={}}
    resume(){this.state='running';return Promise.resolve()}
    createOscillator(){
     const scope=window;
     return {type:'sine',frequency:{setValueAtTime(value){scope.__studyFlowToneFrequencies.push(value)}},connect(){},start(){},stop(){}};
    }
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}}
   }
   window.AudioContext=TestAudioContext;
   window.webkitAudioContext=TestAudioContext;
   let currentTime=Date.now();
   Date.now=()=>currentTime;
   window.__advanceStudyFlowClock=milliseconds=>{currentTime+=milliseconds};
  });
  await p.goto(baseUrl,{waitUntil:'domcontentloaded'});
  await p.waitForSelector('#todayDate',{state:'attached',timeout:15000});
  await fixture(p);
  await p.reload({waitUntil:'domcontentloaded'});
  await p.waitForSelector('#todayDate',{state:'attached',timeout:15000});
  await pageTo(p,'focus');
  const course=await p.locator('#focusCourse option').evaluateAll(options=>options.find(option=>option.value)?.value||'');
  assert.ok(course,'focus timer has no selectable course');
  await p.locator('#focusCourse').selectOption(course);
  await p.locator('#focusCustomMinutes').fill('1');
  await p.locator('[data-action="apply-focus-custom"]').click();
  await p.locator('#timerStart').click();
  assert.match(await p.locator('#timerStart').innerText(),/مکث/,'timer did not start');
  await p.evaluate(()=>window.__advanceStudyFlowClock(62000));
  await p.waitForFunction(()=>window.__studyFlowVibrationPatterns.length===1&&window.__studyFlowToneFrequencies.length===3,{timeout:5000});
  assert.deepEqual(await p.evaluate(()=>window.__studyFlowVibrationPatterns[0]),[350,150,350,150,550],'timer completion did not request the vibration pattern');
  assert.deepEqual(await p.evaluate(()=>window.__studyFlowToneFrequencies),[880,740,880],'timer completion did not play the three-note sound');
  assert.match(await p.locator('#timerMode').innerText(),/استراحت/,'focus completion did not transition to break mode');
  await p.waitForTimeout(500);
  assert.equal(await p.evaluate(()=>window.__studyFlowVibrationPatterns.length),1,'timer completion alert repeated after ending');
  console.log('PASS timer completion sound and vibration / '+g.label);
 }finally{await ctx.close()}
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
  assert.equal(await p.evaluate(()=>window.StudyFlowStorageContext),'native','installed Android app must use its own storage namespace');
  await verifyStorageIsolation(browser,g,n);
  const box=await p.evaluate(()=>({w:document.documentElement.clientWidth,sw:document.documentElement.scrollWidth,pages:document.querySelectorAll('section.page').length}));
  assert.ok(box.pages>5&&box.sw<=box.w+12,'initial responsive layout overflow: '+JSON.stringify(box));
  const dates=await fixture(p);await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#todayDate',{state:'attached'});

  await pageTo(p,'settings');
  assert.equal(await p.evaluate(()=>window.StudyFlowNativeApp),true,'native app marker must be present');
  assert.match(await p.locator('#installAppBtn').innerText(),/از قبل نصب شده/);
  assert.match(await p.locator('#installAppHint').innerText(),/از قبل روی این دستگاه نصب شده/);
  await p.locator('#installAppBtn').click();await p.waitForFunction(()=>document.querySelector('#toast')?.classList.contains('show'));
  assert.match(await p.locator('#toast').innerText(),/از قبل روی این دستگاه نصب شده است/);
  assert.equal(await p.locator('#profileGrade option[value="7"]').count(),1,'grade 7 is missing from profile settings');
  await p.locator('#profileGrade').selectOption('7');
  await p.locator('[data-action="save-profile"]').click();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}').profile?.grade==='7');
  const seventhGrade=await p.evaluate(()=>{
   const saved=JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}');
   return {
    grade:saved.profile?.grade,
    courses:(saved.courses||[]).filter(c=>c.active!==false&&String(c.grade)==='7'&&c.source==='curriculum').map(c=>c.name),
    aiOption:!!document.querySelector('#aiGrade option[value="7"]'),
    futureGrade:document.querySelector('#beyondPromptGrade')?.value
   };
  });
  assert.equal(seventhGrade.grade,'7','grade 7 profile selection was not saved');
  assert.ok(seventhGrade.courses.includes('ریاضی')&&seventhGrade.courses.includes('علوم تجربی')&&seventhGrade.courses.includes('فرهنگ و هنر'),'grade 7 curriculum was not created correctly: '+JSON.stringify(seventhGrade.courses));
  assert.equal(seventhGrade.aiOption,true,'grade 7 is missing from AI grade selection');
  assert.equal(seventhGrade.futureGrade,'8','future-grade study builder must start from grade 8 when current grade is 7');
  await pageTo(p,'ai');
  assert.equal(await p.locator('#aiGrade').inputValue(),'7','AI study tools did not follow the selected grade 7 profile');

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
   const saved=JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}');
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
  assert.equal(await p.evaluate(()=>(JSON.parse(localStorage.getItem(window.StudyFlowStorageKey)||'{}').tasks||[]).some(x=>x.title==='تکلیف فرم آزمایشی')),true);

  for(const name of ['home','school','time','focus','planner','tasks','exams','quiz','settings']){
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
  await verifyEssayGradeNavigationWarning(browser,g);
  if(g.mode==='mobile'&&n===1)await verifyTimerCompletionAlerts(browser,g);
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
