import { getLandmark } from '../data.mjs';

const asset = name => new URL(name, import.meta.url).href;
const byId = id => document.getElementById(id);
const [{ scenes, entries, stage }, runtime] = await Promise.all([
  fetch(asset('guide.json')).then(response => response.json()),
  fetch(asset('runtime.json'), { cache:'no-store' }).then(response => response.json()).catch(() => ({})),
]);
const apiBase = typeof runtime.apiBase === 'string' ? runtime.apiBase.replace(/\/+$/, '') : '';
const api = (path, options = {}) => fetch(apiBase + path, {
  ...options, signal: AbortSignal.timeout(12000),
});

const strings = {
  zh: {
    health:'实时问答在线', offline:'知识库预览', connecting:'正在连接实时问答…',
    architecture:'本景点', read:'朗读回答', stopRead:'停止朗读', saved:'知识库讲解',
    greeting:'你好，我是阿榫，你的平遥导览员。你可以问我这座院子的故事、日昇昌的汇兑，或者同兴公镖局的见闻。',
    reading:'正在朗读回答', readError:'浏览器暂时无法朗读，回答已显示在上方。',
    stopVideo:'停止口播', stopped:'已停止口播，可以继续提问。', playPrompt:'点击画面中的播放按钮开始口播。',
    unknown:'我的导览资料暂时没有这题。你可以选一个上方问题，或问日昇昌的汇兑、银两和汇票防伪。',
    'dialog-title':'和导览员聊聊', intro:'听本景点', send:'提问',
    'ask-label':'输入问题', placeholder:'输入你的问题…', bank:'日昇昌票号', escort:'同兴公镖局',
    welcome:'选一道示例，或输入你对这座古城的问题。',
    queued:'正在等候导览员…', responding:'正在生成口播…', streaming:'正在播放口播', done:'本次口播结束',
    speak:'语音提问', stopVoice:'结束录音', openingMic:'等待麦克风权限…', listening:'正在录音。说完后点结束录音。',
    transcribing:'正在识别语音…', micError:'麦克风不可用，也可以在下方输入问题。', asrError:'没有听清，请重新录音。',
    error:'这次口播中断，请重试。', busy:'导览员正在接待其他访客，请稍后重试。', offlineError:'导览员暂未连接，请稍后再试。',
    playing:'播放口播', mute:'静音', unmute:'开启声音', introQuestion:'请介绍这个场景。', visitor:'你',
  },
  en: {
    health:'Live Q&A', offline:'Knowledge-base preview', connecting:'Connecting to the guide…',
    architecture:'This stop', read:'Read aloud', stopRead:'Stop reading', saved:'From the guide notes',
    greeting:'Hi, I’m Asun, your guide to Pingyao. Ask me about this courtyard, Rishengchang’s draft bank, or Tongxinggong’s escort agency.',
    reading:'Reading the answer aloud', readError:'Your browser couldn’t read this aloud. The answer is shown above.',
    stopVideo:'Stop narration', stopped:'Narration stopped. You can ask another question.', playPrompt:'Select Play narration in the video to start.',
    unknown:'My guide notes do not cover that question. Try a suggested question, or ask about draft banks and escort agencies.',
    'dialog-title':'Ask your guide', intro:'Hear this stop', send:'Ask',
    'ask-label':'Enter a question', placeholder:'Ask a question…', bank:'Rishengchang', escort:'Tongxinggong Escort Agency',
    welcome:'Choose a suggested question, or ask your own.',
    queued:'Waiting for the guide…', responding:'Preparing the narration…', streaming:'Playing the narration', done:'Narration complete',
    speak:'Speak', stopVoice:'Finish', openingMic:'Waiting for microphone access…', listening:'Recording. Select Finish when you are done.',
    transcribing:'Transcribing…', micError:'The microphone is unavailable. You can type your question below.', asrError:'I couldn’t hear that clearly. Please try again.',
    error:'The narration was interrupted. Please try again.', busy:'The guide is helping another visitor. Please try again in a moment.',
    offlineError:'The guide is temporarily disconnected. Please try again later.', playing:'Play narration', mute:'Mute', unmute:'Unmute',
    introQuestion:'Please introduce this landmark.', visitor:'You',
  },
};
const params = new URLSearchParams(location.search);
const scene = scenes.find(item => item.id === params.get('scene')) || scenes[2];
const landmarkInfo = getLandmark(params.get('stop'));
const contextual = (landmarkInfo?.qa || []).map(([q, a], index) => ({
  id:'architecture-' + index, topic:'architecture', order:index, q:{ en:q, zh:q }, a:{ en:a, zh:a },
}));
const records = [...entries, ...contextual];
let lang = 'en';
try { if (localStorage.getItem('pingyao-guide-language') === 'zh') lang = 'zh'; }
catch { /* A blocked preferences store should not stop the guide. */ }
let topic = scene.id === '05_tongxinggong' ? 'escort' :
  scene.id === '03_rishengchang' ? 'bank' : 'architecture';
let previous = null, matched = null;
let reading = null;
let replyLanguage = lang;
let online = apiBase ? null : false, busy = false, turnToken = 0, currentMedia = null;
let statusKey = '', submitted = '', reply = '';
let recording = null, voicePhase = '';
const video = byId('player');
const landmark = byId('landmark');
const standby = byId('standby');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let motionSource = '';
const stageStyle = byId('stage').style;
stageStyle.aspectRatio = `${stage.width} / ${stage.height}`;
for (const [name, value] of Object.entries(stage.actor)) {
  const extent = ['left', 'width'].includes(name) ? stage.width : stage.height;
  stageStyle.setProperty('--actor-' + name, `${100 * value / extent}%`);
}
// CSS mask positions resolve against the space left after sizing the mask.
stageStyle.setProperty('--mask-x', `${100 * stage.actor.left / (stage.width - stage.actor.width)}%`);
stageStyle.setProperty('--mask-y', `${100 * stage.actor.top / (stage.height - stage.actor.height)}%`);

function showMotion(action) {
  const url = asset('face-' + action + '.mp4');
  standby.loop = action === 'idle';
  if (url !== motionSource) {
    motionSource = url;
    standby.hidden = true;
    standby.src = url;
  }
  if (standby.loop && reducedMotion.matches) {
    standby.pause();
    standby.hidden = true;
    return;
  }
  if (video.hidden) void standby.play().catch(() => {});
}

standby.onplaying = () => { standby.hidden = false; };
standby.onerror = () => { standby.hidden = true; };
standby.onended = () => { showMotion('idle'); };

const codec = 'video/mp4; codecs="avc1.42c01f, mp4a.40.2"';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const t = key => strings[lang][key];
const photo = item => asset(item.id + '.jpg');

function button(text, klass, onClick) {
  const node = document.createElement('button');
  node.textContent = text;
  node.type = 'button';
  node.className = klass;
  node.addEventListener('click', onClick);
  return node;
}

function setStatus(key) {
  statusKey = key;
  byId('status').textContent = key ? t(key) : '';
}

function renderConversation() {
  const conversation = byId('conversation');
  byId('answer').textContent = reply || (submitted ? '' : t('welcome'));
  byId('answer').hidden = !!submitted && !reply;
  let message = document.querySelector('.visitor-question');
  if (!message) {
    message = document.createElement('p');
    message.className = 'visitor-question';
    conversation.prepend(message);
  }
  message.hidden = !submitted;
  message.textContent = submitted ? t('visitor') + ' · ' + submitted : '';
}

function renderScene() {
  byId('stage-title').textContent = scene[lang];
  byId('stage-alt').textContent = scene[lang === 'zh' ? 'en' : 'zh'];
  byId('stage-alt').lang = lang === 'en' ? 'zh-Hans' : 'en';
  landmark.src = photo(scene);
  landmark.alt = scene[lang];
  if (!motionSource) showMotion('idle');

}

function renderTopics() {
  byId('topics').replaceChildren(...[...(contextual.length ? ['architecture'] : []), 'bank','escort'].map(key => {
    const tab = button(t(key), 'topic', () => { topic = key; renderTopics(); });
    tab.setAttribute('aria-pressed', String(topic === key));
    return tab;
  }));
  const group = entries.find(row => row.id === matched && row.topic === topic);
  const prompts = topic === 'architecture' ? contextual.slice() : entries.filter(row => row.topic === topic && row.order === 0);
  if (topic === 'bank' && !group) {
    const security = entries.find(row => row.id === 'bank-1-2');
    prompts[2] = security;
  }
  if (group) {
    const nearby = entries.filter(row => row.topic === topic && row.group === group.group && row.id !== matched);
    prompts.splice(0, prompts.length, ...nearby, ...prompts.filter(row => row.group !== group.group));
  }
  byId('prompts').replaceChildren(...prompts.map(row => {
    const item = button(row.q[lang], 'prompt', () => submit(row.id, row.q[lang]));
    item.disabled = busy || !!voicePhase;
    return item;
  }));
}

function renderHealth() {
  byId('availability').dataset.online = String(online);
  byId('health').textContent = t(online === null ? 'connecting' : online ? 'health' : 'offline');
}

function render() {
  document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  for (const id of ['dialog-title','intro','send','ask-label']) byId(id).textContent = t(id);
  byId('question').placeholder = t('placeholder');
  byId('read-answer').textContent = t(reading ? 'stopRead' : 'read');
  byId('play').textContent = t('playing');
  byId('stop-video').textContent = t('stopVideo');
  byId('audio').textContent = t(video.muted ? 'unmute' : 'mute');
  byId('zh').setAttribute('aria-pressed', String(lang === 'zh'));
  byId('en').setAttribute('aria-pressed', String(lang === 'en'));
  renderHealth();
  renderScene();
  renderTopics();
  renderConversation();
  setStatus(statusKey);
  setBusy(busy);
}

function setBusy(value) {
  busy = value;
  for (const node of [byId('send'), byId('intro'), ...document.querySelectorAll('.prompt')]) {
    node.disabled = busy || !!voicePhase;
  }
  const voice = byId('voice');
  voice.hidden = online !== true;
  voice.disabled = busy || ['openingMic','transcribing'].includes(voicePhase);
  byId('read-answer').hidden = busy || !reply || !window.speechSynthesis;
  byId('stop-video').hidden = !busy || !currentMedia || currentMedia.closed;
  voice.setAttribute('aria-pressed', String(voicePhase === 'listening'));
  voice.textContent = t(voicePhase === 'listening' ? 'stopVoice' : 'speak');
}

function clearTurn() {
  ++turnToken;
  stopReading();
  if (recording) stopRecording(recording);
  recording = null;
  voicePhase = '';
  previous = null;
  matched = null;
  reply = '';
  submitted = '';
  setBusy(false);
  setStatus('');
  if (currentMedia) currentMedia.close();
  currentMedia = null;
}

function stopRecording(session) {
  clearTimeout(session.timeout);
  if (session.recorder.state !== 'inactive') session.recorder.stop();
  for (const track of session.stream.getTracks()) track.stop();
}

async function askByVoice() {
  if (recording) {
    stopRecording(recording);
    return;
  }
  if (busy || voicePhase) return;
  if (online === false) { setStatus('offlineError'); return; }
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) { setStatus('micError'); return; }
  const token = turnToken;
  const language = lang;
  voicePhase = 'openingMic';
  setStatus(voicePhase);
  setBusy(busy);
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount:1, echoCancellation:true, noiseSuppression:true } });
    if (token !== turnToken) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    const mimeType = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus']
      .find(type => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond:64000 });
    const clips = [];
    const session = { stream, recorder };
    recorder.ondataavailable = event => { if (event.data.size) clips.push(event.data); };
    recorder.onstop = async () => {
      stopRecording(session);
      if (recording !== session || token !== turnToken) return;
      recording = null;
      voicePhase = 'transcribing';
      setStatus(voicePhase);
      setBusy(busy);
      let turn = null, error = 'asrError';
      try {
        const query = new URLSearchParams({ lang:language, scene:scene.id });
        if (previous) query.set('parent', previous);
        const reply = await api('/api/voice-turn?' + query, {
          method:'POST', body:new Blob(clips, { type:recorder.mimeType || clips[0]?.type }),
        });
        if (reply.ok) turn = await reply.json();
        if (reply.status === 429) error = 'busy';
      } catch { /* The user can retry the utterance. */ }
      if (token !== turnToken) return;
      voicePhase = '';
      setBusy(busy);
      if (turn?.id && turn.text) {
        byId('question').value = '';
        void submit(null, turn.text, turn.id);
      } else setStatus(error);
    };
    recorder.start();
    session.timeout = setTimeout(() => stopRecording(session), 12000);
    recording = session;
    voicePhase = 'listening';
    setStatus(voicePhase);
    setBusy(busy);
  } catch {
    for (const track of stream?.getTracks() || []) track.stop();
    if (token !== turnToken) return;
    voicePhase = '';
    setBusy(busy);
    setStatus('micError');
  }
}

class Narration {
  constructor(token, file) {
    this.token = token;
    this.chunks = [];
    this.file = file;
    this.complete = Boolean(file);
    this.position = 0;
    this.urls = [];
    this.source = null;
    this.usingMse = false;
    this.error = false;
    this.playAttempt = 0;
    this.chain = Promise.resolve();
    this.failed = false;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      this.audioPrimed = new AudioContextClass();
      this.audioPrimed.resume().catch(() => {});
    }
    const MediaSourceClass = window.MediaSource;
    if (file) {
      video.src = file;
    } else if (MediaSourceClass?.isTypeSupported(codec)) {
      try {
        this.source = new MediaSourceClass();
        this.usingMse = true;
        this.attach(URL.createObjectURL(this.source));
        this.source.addEventListener('sourceopen', () => {
          try {
            this.buffer = this.source.addSourceBuffer(codec);
            this.buffer.mode = 'sequence';
            this.writeNext();
          } catch {
            this.switchToClips();
          }
        }, { once: true });
      } catch {
        this.usingMse = false;
      }
    }
    video.onended = () => this.ended();
    video.onerror = () => { if (this.usingMse) this.switchToClips(); else this.fail(); };
  }
  attach(url) {
    this.urls.push(url);
    video.src = url;
  }
  async play() {
    if (this.closed || this.failed || this.token !== turnToken) return;
    const attempt = ++this.playAttempt;
    const active = () => !this.closed && this.token === turnToken && attempt === this.playAttempt;
    const prompt = () => {
      if (!active()) return;
      byId('play').hidden = false;
      setStatus('playPrompt');
    };
    const loadTimer = setTimeout(prompt, 8000);
    try {
      await video.play();
      if (!active()) return;
      video.hidden = false;
      standby.pause();
      byId('audio').hidden = false;
      byId('play').hidden = true;
      setStatus('streaming');
    } catch (error) {
      if (!active()) return;
      if (error.name === 'NotAllowedError') prompt();
      else if (error.name !== 'AbortError') this.fail();
    } finally {
      clearTimeout(loadTimer);
    }
  }
  push(bytes) {
    if (this.closed) return;
    this.chunks.push(bytes);
    if (this.usingMse) this.writeNext();
    else if (this.position === this.chunks.length-1 && video.hidden) this.clip();
  }
  writeNext() {
    if (!this.usingMse || !this.buffer || this.draining || this.token !== turnToken) return;
    this.draining = true;
    this.chain = this.chain.then(async () => {
      while (this.usingMse && this.position < this.chunks.length) {
        const bytes = this.chunks[this.position];
        await new Promise((resolve,reject) => {
          const clear = () => {
            this.buffer.removeEventListener('updateend', success);
            this.buffer.removeEventListener('error', failure);
          };
          const success = () => { clear(); resolve(); };
          const failure = () => { clear(); reject(new Error('Could not append video part')); };
          this.buffer.addEventListener('updateend', success);
          this.buffer.addEventListener('error', failure);
          try { this.buffer.appendBuffer(bytes); } catch (error) { clear(); reject(error); }
        });
        ++this.position;
        if (this.position === 1) void this.play();
      }
      if (this.complete && this.source.readyState === 'open') this.source.endOfStream();
    }).catch(() => this.switchToClips()).finally(() => { this.draining = false; });
  }
  switchToClips() {
    if (!this.usingMse || this.token !== turnToken) return;
    this.usingMse = false;
    this.position = 0;
    if (this.chunks.length) this.clip();
  }
  clip() {
    if (this.token !== turnToken || this.position >= this.chunks.length) return;
    this.attach(URL.createObjectURL(new Blob([this.chunks[this.position]], { type:'video/mp4' })));
    void this.play();
  }
  ended() {
    if (this.token !== turnToken) return;
    if (this.file || this.usingMse) {
      if (this.complete) this.finish();
      return;
    }
    ++this.position;
    if (this.position < this.chunks.length) this.clip();
    else if (this.complete) this.finish();
    else video.hidden = true;
  }
  seal(failed) {
    this.complete = true;
    this.failed = failed && this.chunks.length === 0;
    this.error = failed;
    if (this.failed || (!this.usingMse && this.position >= this.chunks.length)) this.finish();
    else if (this.usingMse) this.writeNext();
  }
  fail() {
    this.error = true;
    this.failed = true;
    this.finish();
  }
  finish() {
    if (this.token !== turnToken) return;
    this.close();
    setBusy(false);
    setStatus(this.error ? 'error' : 'done');
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    video.onended = null;
    video.onerror = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.hidden = true;
    showMotion('idle');
    byId('audio').hidden = true;
    byId('play').hidden = true;
    for (const url of this.urls) URL.revokeObjectURL(url);
    if (this.audioPrimed?.state !== 'closed') this.audioPrimed?.close().catch(() => {});
  }
}

const sampleClips = {
  '03_rishengchang': {
    'zh:intro':'rishengchang-intro-zh.mp4',
    'en:bank-1-2':'rishengchang-security-en.mp4',
  },
};
const normalize = text => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const localAliases = [
  [/防伪|伪造|密押|verify|forg(e|ery)|genuine|secret.?code/i, 'bank-1-2'],
  [/雷履泰|lei l[uüù]tai/i, 'bank-2-0'],
  [/身股|分红|labor shares|labour shares/i, 'bank-3-0'],
  [/镖旗|插旗|escort flags?/i, 'escort-2-0'],
  [/票号|汇兑|日[昇升]昌|draft bank|remittance|transferr?ing money/i, 'bank-1-0'],
];

function stopReading() {
  if (!reading) return;
  reading = null;
  window.speechSynthesis.cancel();
  byId('read-answer').textContent = t('read');
  setStatus('saved');
}

function readReply() {
  if (!reply || busy || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
  const utterance = new SpeechSynthesisUtterance(reply);
  utterance.lang = replyLanguage === 'zh' ? 'zh-CN' : 'en-GB';
  reading = utterance;
  byId('read-answer').textContent = t('stopRead');
  setStatus('reading');
  const finish = status => {
    if (reading !== utterance) return;
    reading = null;
    byId('read-answer').textContent = t('read');
    setStatus(status);
  };
  utterance.onend = () => finish('saved');
  utterance.onerror = () => finish('readError');
  try {
    window.speechSynthesis.speak(utterance);
  } catch {
    finish('readError');
  }
}

function showOfflineReply(entry, question) {
  currentMedia?.close();
  const key = normalize(question);
  const greeting = /^(?:greet|hi|hello|whoareyou|whatsyourname|whatisyourname|你是谁|你叫什么|你叫什么名字|你好|介绍一下你自己)$/.test(entry || key);
  const alias = localAliases.find(([pattern]) => pattern.test(question))?.[1];
  const record = records.find(row => row.id === entry) ||
    records.find(row => Object.values(row.q).some(value => normalize(value) === key)) ||
    entries.find(row => row.id === alias);
  submitted = question;
  reply = entry === 'intro' ? scene.intro[lang] :
    greeting ? t('greeting') : record?.a[lang] || t('unknown');
  replyLanguage = record?.topic === 'architecture' ? 'en' : lang;
  matched = record?.id ?? null;
  if (record) topic = record.topic;
  renderConversation();
  renderTopics();
  const clip = sampleClips[scene.id]?.[lang + ':' + (entry === 'intro' ? entry : matched)];
  if (clip) {
    currentMedia = new Narration(++turnToken, asset(clip));
    setBusy(true);
    setStatus('responding');
    void currentMedia.play();
  } else {
    setBusy(false);
    const known = record || greeting || entry === 'intro';
    setStatus(known ? 'saved' : '');
    if (known) readReply();
  }
}

async function submit(entry, question, queuedId) {
  if (busy || voicePhase || !question.trim()) return;
  stopReading();
  if (!queuedId && (online !== true || entry?.startsWith('architecture-'))) {
    showOfflineReply(entry, question);
    return;
  }
  const token = ++turnToken;
  if (currentMedia) currentMedia.close();
  const media = new Narration(token);
  currentMedia = media;
  submitted = question;
  reply = '';
  renderConversation();
  setBusy(true);
  setStatus('queued');
  try {
    let id = queuedId;
    if (!id) {
      const response = await api('/api/turn', {
        method:'POST', headers: { 'Content-Type':'application/json' },
        body: JSON.stringify({ entry, question, scene:scene.id, lang, parent:previous })
      });
      if (token !== turnToken) return;
      if (!response.ok) {
        const error = response.status === 429 ? 'busy' : response.status === 503 ? 'offlineError' : 'error';
        media.close(); setBusy(false);
        if (response.status === 503) {
          online = false;
          renderHealth();
          showOfflineReply(entry, question);
        } else setStatus(error);
        return;
      }
      ({ id } = await response.json());
    }
    let seen = 0;
    const base = '/api/turn/' + id;
    const imminent = api(base + '/part/0?wait=1').then(result => result.ok ? result.arrayBuffer() : null)
      .catch(() => null).then(bytes => {
        if (bytes && token === turnToken) media.push(bytes);
        return Boolean(bytes);
      });
    const deadline = Date.now() + 120_000;
    while (token === turnToken && Date.now() < deadline) {
      const response = await api(base);
      if (token !== turnToken) return;
      if (!response.ok) break;
      const turn = await response.json();
      if (turn.answer && !reply) {
        reply = turn.answer;
        replyLanguage = lang;
        if (entry !== 'greet') {
          previous = id;
          matched = turn.match;
          if (matched) topic = entries.find(row => row.id === matched)?.topic ?? topic;
        }
        renderConversation();
        renderTopics();
        if (!media.chunks.length) setStatus('responding');
      }
      if (seen === 0 && turn.parts && await imminent) seen = 1;
      if (token !== turnToken) return;
      if (seen < turn.parts) {
        const indices = Array.from({ length: Math.min(4, turn.parts-seen) }, (_, i) => seen+i);
        const parts = await Promise.all(indices.map(async index => {
          const result = await api(base + '/part/' + index);
          if (!result.ok) throw new Error('Part unavailable');
          return result.arrayBuffer();
        }));
        if (token !== turnToken) return;
        for (const part of parts) media.push(part);
        seen += parts.length;
      }
      if (seen >= turn.parts && ['done','error'].includes(turn.state)) {
        media.seal(turn.state === 'error');
        return;
      }
      await pause(seen < turn.parts ? 35 : 290);
    }
    if (token === turnToken) media.seal(true);
  } catch {
    if (token === turnToken) {
      if (!queuedId && !media.chunks.length && !reply) {
        online = false;
        renderHealth();
        showOfflineReply(entry, question);
      } else media.seal(true);
    }
  }
}

async function health() {
  try { online = Boolean(apiBase) && (await (await api('/api/health')).json()).online === true; }
  catch { online = false; }
  renderHealth();
  setBusy(busy);
}

for (const id of ['zh','en']) byId(id).addEventListener('click', () => {
  if (lang === id) return;
  clearTurn();
  lang = id;
  try { localStorage.setItem('pingyao-guide-language', lang); } catch { /* Optional preference. */ }
  render();
});
byId('intro').addEventListener('click', () => submit('intro', t('introQuestion')));
byId('voice').addEventListener('click', askByVoice);
byId('read-answer').addEventListener('click', () => {
  if (reading) stopReading();
  else readReply();
});
byId('stop-video').addEventListener('click', () => {
  ++turnToken;
  currentMedia?.close();
  currentMedia = null;
  setBusy(false);
  setStatus('stopped');
});
byId('ask').addEventListener('submit', event => {
  event.preventDefault();
  const question = byId('question');
  if (!busy && question.value.trim()) {
    void submit(null, question.value);
    question.value = '';
  }
});
byId('play').addEventListener('click', () => currentMedia?.play());
byId('audio').addEventListener('click', () => {
  video.muted = !video.muted;
  byId('audio').textContent = t(video.muted ? 'unmute' : 'mute');
});
render();
void health();
if (apiBase) setInterval(health, 8000);
window.addEventListener('pagehide', clearTurn);
if (parent !== window) {
  const notifyHeight = () => parent.postMessage({
    type:'pingyao-guide-height', height:Math.ceil(document.body.getBoundingClientRect().height),
  }, location.origin);
  new ResizeObserver(notifyHeight).observe(document.body);
  notifyHeight();
}
