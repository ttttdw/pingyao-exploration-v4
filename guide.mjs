const scenes = {
  gate: '01_yingxun_gate',
  tower: '02_city_tower',
  rishengchang: '03_rishengchang',
  yamen: '04_county_yamen',
  escort: '05_tongxinggong',
  temple: '06_confucian_temple',
};

export function mountGuide(panel, host, landmarkId) {
  let frame;
  const update = () => {
    if (!panel.open) {
      frame?.remove();
      frame = null;
      return;
    }
    if (frame) return;
    frame = document.createElement('iframe');
    frame.title = '阿榫 · Pingyao digital guide';
    frame.className = 'guide-frame';
    frame.allow = 'microphone; autoplay';
    frame.src = new URL(`digital-guide/index.html?stop=${encodeURIComponent(landmarkId)}&scene=${scenes[landmarkId]}`, import.meta.url);
    host.append(frame);
  };
  const resize = event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== location.origin ||
        event.data?.type !== 'pingyao-guide-height' ||
        !Number.isInteger(event.data.height)) return;
    frame.style.height = Math.max(300, Math.min(1600, event.data.height)) + 'px';
  };
  panel.addEventListener('toggle', update);
  window.addEventListener('message', resize);
  update();
  return {
    close() {
      panel.removeEventListener('toggle', update);
      window.removeEventListener('message', resize);
      frame?.remove();
    },
  };
}
