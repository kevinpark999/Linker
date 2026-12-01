(() => {
'use strict';
const $ = id => document.getElementById(id);
const integral = (a,b,term) => `<span class="int"><b>∫</b><sup>${b}</sup><sub>${a}</sub></span>${term}`;
const F = (a,b) => integral(a,b,'f(x) dx');
const G = (a,b) => integral(a,b,'g(x) dx');
const thoughts = [
  {title:'구하려는 식을 주어진 적분과 연결하기',reason:'목표의 xf′(x)와 주어진 ∫f(x)를 보고 부분적분을 떠올려요.',formula:`${integral(1,8,'xf′(x) dx')} = 63 − ${F(1,8)}`},
  {title:'입력의 관계로 다음 구간의 적분 구하기',reason:'g(2x) = 2f(x)에서 입력이 두 배로 연결되므로, 적분 구간도 두 배로 옮겨요.',formula:`${G('2a','2b')} = 4 ${F('a','b')}`},
  {title:'역함수의 넓이 관계로 필요한 적분 구하기',reason:'증가함수 f와 역함수 g가 (a,a), (b,b)에서 만나면 두 적분의 합을 알아요.',formula:`${F('a','b')} + ${G('a','b')} = b² − a²`}
];
const steps = [
  {title:'적분하는 식 연결하기',goal:'구하려는 적분을, 주어진 f의 적분과 연결해요.',question:'구하려는 식을 주어진 정보와 연결하려면 무엇을 바꿔야 할까?',concept:'부분적분',why:'구하려는 식에는 xf′(x), 주어진 정보에는 f(x)의 적분이 있어요. x는 미분하면 1로 단순해지고, f′(x)는 적분하면 f(x)가 되므로 부분적분을 떠올려요.',formula:`${integral(1,8,'xf′(x) dx')} = [xf(x)]₁⁸ − ${F(1,8)}`,check:'부분적분을 떠올린 이유가 이해되나요?',recap:[],detail:'단순히 두 함수의 곱이어서만은 아니에요. 부분적분한 결과가 문제에서 알려 준 ∫f(x)와 연결된다는 점이 결정적인 단서예요.'},
  {title:'알고 있는 적분을 다음 구간으로 연결하기',goal:'[1,2]에서의 f 적분으로 [2,4]에서의 g 적분을 구해요.',question:'알고 있는 구간의 적분을, 어떤 조건으로 다음 구간에 이어 줄 수 있을까?',concept:'입력 구간의 대응과 치환적분',why:'이 질문 때문에 g(2x) = 2f(x)를 봐요. 알고 있는 구간에 맞춰 x를 1부터 2까지 움직이면 2x는 2부터 4까지 움직여요. t=2x로 치환하면 dt=2 dx예요.',formula:`${G(2,4)} = 4 ${F(1,2)} = 5`,check:'함수값의 2배와 적분 폭의 2배가 함께 반영되는 이유를 이해했나요?',recap:[0],detail:'x=1일 때 g(2)=2f(1), x=1.5일 때 g(3)=2f(1.5), x=2일 때 g(4)=2f(2)예요. 중간의 모든 값에서도 연결돼요. 다음 구간을 추측한 게 아니라, 아는 구간을 조건에 넣었더니 다음 구간이 나온 거예요.'},
  {title:'역함수의 적분을 연결하는 개념 이해하기',goal:'이미 구한 g의 적분을 필요한 f의 적분과 연결해요.',question:'두 함수가 역함수라는 사실로, 두 적분의 합을 알 수 있을까?',concept:'역함수 그래프의 대칭과 넓이 관계',why:'증가함수 f와 역함수 g의 그래프는 y=x에 대칭이에요. f(a)=a, f(b)=b이면 두 적분의 영역을 합친 넓이는 큰 정사각형에서 작은 정사각형을 뺀 b²−a²가 돼요. 이 개념을 아니까, 이제 구간 양 끝이 교점인지 확인하려는 거예요.',formula:thoughts[2].formula,check:'교점을 확인하면 두 적분의 합을 알 수 있다는 개념이 이해되나요?',recap:[0,1],detail:'일반적인 역함수 적분 관계는 ∫ₐᵇ f(x)dx + ∫f(a)^f(b) g(y)dy = bf(b)−af(a)예요. f(a)=a, f(b)=b를 넣으면 두 적분 구간이 같아지고 오른쪽이 b²−a²로 바뀌어요.'},
  {title:'교점을 확인하고 [2,4]의 f 적분 구하기',goal:'역함수의 넓이 관계를 적용할 끝점을 확인해요.',question:'합에서 아는 적분을 빼려면, 먼저 어떤 적용 조건을 확인해야 할까?',concept:'역함수에서 입력과 출력의 교환',why:'x=1을 넣으면 g(2)=2f(1)=2이므로 f(2)=2예요. x=2를 넣으면 g(4)=2f(2)=4이므로 f(4)=4예요. 따라서 양 끝은 (2,2), (4,4)이고 넓이 관계를 적용할 수 있어요.',formula:`${F(2,4)} = (4² − 2²) − 5 = 7`,check:'g의 적분에서 f의 적분으로 돌아온 흐름이 이해되나요?',recap:[0,1,2],detail:'g(2)=2는 f(2)=2와 같은 뜻이에요. 교점이 확인된 뒤 ∫₂⁴f+∫₂⁴g=12를 쓰고, 이미 아는 g의 적분 5를 빼요.'},
  {title:'새롭게 알게 된 구간에서 같은 연결 반복하기',goal:'[2,4]의 f 적분을 출발점으로 [4,8]까지 이어 가요.',question:'방금 얻은 정보를 출발점으로, 같은 연결을 다시 쓸 수 있을까?',concept:'조건의 반복 적용',why:'x가 [2,4]를 움직이면 2x는 [4,8]을 움직여요. 따라서 ∫₄⁸g=4×7=28이에요. 또 x=4에서 g(8)=2f(4)=8이므로 f(8)=8이에요. 끝점이 확인되어 역함수의 넓이 관계를 다시 쓸 수 있어요.',formula:`${F(4,8)} = (8² − 4²) − 28 = 20`,check:'앞 구간의 f → 다음 구간의 g → 다음 구간의 f라는 반복 구조가 보이나요?',recap:[0,1,2],detail:'반복한 것은 두 개의 연결이에요. ① 2x 조건으로 다음 구간의 g를 구하고 ② 역함수 넓이 관계로 그 구간의 f를 구해요.'},
  {title:'처음 목표로 돌아와 답 구하기',goal:'세 구간의 적분을 합쳐 원래 구하려던 적분에 넣어요.',question:'구간별로 얻은 정보를 처음의 부분적분 식에 어떻게 넣을까?',concept:'정적분의 구간 가법성',why:'[1,2], [2,4], [4,8]은 [1,8] 전체를 채워요. f(1)=1, f(8)=8이므로 부분적분의 경계항은 64−1=63이에요.',formula:`${F(1,8)} = 5/4 + 7 + 20 = 113/4<br>${integral(1,8,'xf′(x) dx')} = 63 − 113/4 = 139/4<br>p + q = 143`,check:'위의 핵심 생각과 서로 이어지는 흐름을 이해했나요?',recap:[0,1,2],detail:'부분적분으로 식을 연결하고, 2x 조건으로 구간을 옮기고, 역함수 관계로 f 적분을 구했어요. 두 번째와 세 번째 생각을 반복한 뒤 처음 목표로 돌아왔어요.'}
];
let step=-1, entryMode='', completed=false, awarded=false, score=0, support=false, toastTimer;
let runningSince=null, elapsed=0, timer=null;
const drafts={review:'',explain:''};
const thoughtHTML = () => thoughts.map(t=>`<div class="thought"><h3>${t.title}</h3><p>${t.reason}</p><div class="formula">${t.formula}</div></div>`).join('');
const pathHTML='<p class="small muted">[1,2]의 f → [2,4]의 g → [2,4]의 f → [4,8]의 g → [4,8]의 f</p>';
function notify(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4000);}
function student(text){const el=document.createElement('div');el.className='student';el.textContent=text;$('history').append(el);}
function previewNote(){const el=document.createElement('p');el.className='history-note';el.textContent='입력을 받았어요. 이 시안에서는 자유 입력을 분석하지 않으므로 예시 풀이 흐름을 이어서 보여드려요.';$('history').append(el);}
function render(){
  $('entry').hidden=step>=0||completed;$('lesson').hidden=step<0||completed;$('completed').hidden=!completed;
  if(step<0||completed)return;
  const s=steps[step];
  const recap=s.recap.length?`<div class="recap"><h3>지금까지의 핵심 생각</h3><ol>${s.recap.map(i=>`<li>${thoughts[i].title}</li>`).join('')}</ol></div>`:'';
  const summary=step===5?`<div class="recap"><h3>핵심 생각의 전체 연결</h3>${thoughtHTML()}${pathHTML}</div>`:'';
  $('lesson').innerHTML=`${recap}<div class="step-count">${step+1} / ${steps.length} 단계 · 지금 할 일</div><h2>${s.title}</h2><p class="muted">${s.goal}</p><div class="question">${s.question}</div><div class="section-label">필요한 개념 · ${s.concept}</div><p>${s.why}</p><div class="section-label">조건을 적용하면</div><div class="formula">${s.formula}</div>${summary}<div class="support" ${support?'':'hidden'}><h3>조금 더 구체적으로</h3><p>${s.detail}</p></div><p>${s.check}</p><div class="actions"><button type="button" class="primary" data-action="understood">${step===5?'이해했어':'이해했어요'}</button><button type="button" data-action="help">${step===5?'핵심 생각 다시 설명':'이 개념부터 설명'}</button>${step<5?'<button type="button" data-action="known">이 단계는 알아요</button>':''}</div>`;
}
function start(mode){entryMode=mode;student(mode==='unsure'?'어디서 막혔는지 모르겠어요':'처음부터 모르겠어요');step=0;support=mode==='unsure';render();}
function advance(){
  if(step<0||completed)return;
  if(step===steps.length-1){complete();return;}
  const el=document.createElement('p');el.className='history-note';el.textContent=`확인한 핵심 생각 · ${steps[step].title}`;$('history').append(el);
  step++;support=false;render();
}
function explain(){support=true;render();}
function complete(){if(completed)return;completed=true;if(!awarded){awarded=true;score+=12;}render();openCompletion();}
function openCompletion(){if(!$('complete-dialog').open)$('complete-dialog').showModal();}
$('completion-thoughts').innerHTML=thoughtHTML()+pathHTML+'<p class="section-label">최종 답 · p + q = 143</p>';
document.querySelectorAll('[data-entry]').forEach(button=>button.addEventListener('click',()=>{
  const mode=button.dataset.entry;
  if(mode==='start'||mode==='unsure'){start(mode);return;}
  if(entryMode==='review'||entryMode==='explain')drafts[entryMode]=$('entry-text').value;
  entryMode=mode;$('entry-input').hidden=false;$('entry-upload').hidden=mode!=='review';
  $('entry-label').textContent=mode==='review'?'풀이를 적거나 사진·파일을 선택해 주세요.':'생각한 내용이나 막힌 상황을 글로 적어 주세요.';
  $('entry-text').placeholder=mode==='review'?'예: 부분적분까지 했는데, 다음 적분을 모르겠어요.':'예: 역함수 조건을 어디에 써야 하는지 모르겠어요.';
  $('entry-text').value=drafts[mode];$('entry-feedback').textContent='';$('entry-text').focus();
}));
$('entry-submit').addEventListener('click',()=>{
  const text=$('entry-text').value.trim();const files=entryMode==='review'?Array.from($('entry-file').files):[];
  if(!text&&!files.length){$('entry-feedback').textContent=entryMode==='review'?'글을 적거나 풀이 사진·파일을 선택해 주세요.':'생각한 내용을 글로 적어 주세요.';return;}
  student((entryMode==='review'?'풀이 확인해주세요':'말로 설명하기')+'\n'+text+(files.length?'\n선택한 파일: '+files.map(f=>f.name).join(', '):''));
  previewNote();step=0;support=false;render();
});
$('lesson').addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='understood'||action==='known')advance();if(action==='help')explain();});
$('chat-form').addEventListener('submit',event=>{
  event.preventDefault();const text=$('chat-text').value.trim();
  if(!text){notify('생각한 내용이나 막힌 부분을 적어 주세요.');return;}
  student(text);$('chat-text').value='';const normalized=text.replace(/[\s.!?。]/g,'');
  if(step>=0&&!completed&&['이해했어','이해했어요','이해돼','이해됐어','이해됐어요'].includes(normalized)){advance();return;}
  if(step>=0&&!completed&&['모르겠어','모르겠어요','더구체적으로','이개념부터설명'].includes(normalized)){explain();return;}
  previewNote();if(step<0){step=0;support=false;render();}
});
$('photo-button').addEventListener('click',()=>$('photo-input').click());$('file-button').addEventListener('click',()=>$('file-input').click());
for(const id of ['photo-input','file-input'])$(id).addEventListener('change',()=>{
  $('selected-files').textContent=[...$('photo-input').files,...$('file-input').files].map(f=>f.name).join(', ');
  notify('파일을 선택했어요. 내용 인식과 업로드는 연결 전이에요.');
});
$('sidebar-toggle').addEventListener('click',()=>{const open=$('sidebar').hidden;$('sidebar').hidden=!open;$('layout').classList.toggle('sidebar-open',open);$('sidebar-toggle').setAttribute('aria-expanded',String(open));$('sidebar-toggle').setAttribute('aria-label',open?'학습 기록 닫기':'학습 기록 열기');});
function navigate(name){
  document.querySelectorAll('[data-nav]').forEach(b=>{if(b.dataset.nav===name)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  $('thinking-view').hidden=name!=='thinking';$('other-view').hidden=name==='thinking';if(name==='thinking')return;
  if(name==='progress'){
    $('other-view').innerHTML=`<h2>학습 상황</h2><div class="metric"><span class="muted">학습 점수 · 이번 시안</span><p><strong>+${score}점</strong></p><p class="small muted">같은 예시 문제의 완료 보상은 한 번만 반영해요. 실제 계정에는 저장하지 않아요.</p></div><div class="metric"><span class="muted">학습 시간</span><p><strong id="timer-value"></strong> <button type="button" id="timer-toggle">${runningSince===null?'시작':'종료'}</button></p><span class="small muted">시작을 누른 시점부터 종료할 때까지 측정해요.</span></div><div class="metric"><span class="muted">연속 학습 일수</span><p>기록 연결 전</p></div><div class="metric"><span class="muted">위클리 피드백</span><p>학습 기록이 쌓이면 표시할 영역이에요.</p></div>`;
    updateTimer();$('timer-toggle').addEventListener('click',toggleTimer);
  }else{
    $('other-view').innerHTML=`<h2>${name==='solution'?'풀이 모드':'전체 메뉴'}</h2><p class="muted">이번 화면에서는 사고 모드의 학습 흐름을 확인할 수 있어요.</p><button type="button" id="return-thinking">사고 모드로 돌아가기</button>`;
    $('return-thinking').addEventListener('click',()=>navigate('thinking'));
  }
}
function updateTimer(){const el=$('timer-value');if(!el)return;const sec=Math.floor((elapsed+(runningSince===null?0:Date.now()-runningSince))/1000);el.textContent=`${Math.floor(sec/60)}분 ${sec%60}초`;}
function toggleTimer(){if(runningSince===null){runningSince=Date.now();timer=setInterval(updateTimer,1000);}else{elapsed+=Date.now()-runningSince;runningSince=null;clearInterval(timer);}navigate('progress');}
document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.nav)));
function newQuestion(){
  step=-1;completed=false;support=false;entryMode='';$('history').replaceChildren();$('entry-input').hidden=true;$('entry-text').value='';drafts.review='';drafts.explain='';$('entry-file').value='';$('chat-text').value='';$('photo-input').value='';$('file-input').value='';$('selected-files').textContent='';
  if($('complete-dialog').open)$('complete-dialog').close();navigate('thinking');render();notify('같은 예시 문제로 새 대화를 시작해요.');
}
$('new-question').addEventListener('click',newQuestion);
$('record-open').addEventListener('click',()=>navigate('thinking'));
$('reopen-complete').addEventListener('click',openCompletion);
$('close-dialog').addEventListener('click',()=>$('complete-dialog').close());
$('confirm-complete').addEventListener('click',()=>$('complete-dialog').close());
$('complete-dialog').addEventListener('close',()=>{if(completed)$('reopen-complete').focus();});
render();
})();
