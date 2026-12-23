async function sendPost(expanders, receive) {
  if (window.__salishseaBox?.isConnected) return;
  window.__salishseaStop?.();
  const box = document.createElement('div');
  box.setAttribute('role', 'status');
  Object.assign(box.style, { position: 'fixed', top: '72px', left: '50%', transform: 'translateX(-50%)', zIndex: 2147483647, boxSizing: 'border-box', width: 'min(26rem, 90vw)', background: '#002f49', color: '#fff', padding: '16px', borderRadius: '8px', font: '16px system-ui, sans-serif', boxShadow: '0 4px 24px rgb(0 0 0 / 0.35)' });
  document.body.append(box);
  const say = (text, ...buttons) => {
    const words = document.createElement('div');
    words.textContent = text;
    words.style.marginBottom = '12px';
    box.replaceChildren(words, ...buttons);
  };
  const button = (label, onclick, main) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    Object.assign(b.style, { font: 'inherit', minHeight: '44px', padding: '0 20px', marginRight: '8px', borderRadius: '4px', border: '1px solid #fff', background: main ? '#fff' : 'transparent', color: main ? '#002f49' : '#fff', cursor: 'pointer' });
    b.onclick = onclick;
    return b;
  };
  let stopped = false;
  const close = () => { stopped = true; box.remove(); };
  window.__salishseaBox = box;
  window.__salishseaStop = close;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const sendButton = 'Send this post';
  try {
    const actions = (el) => el.querySelectorAll('[aria-label^="Actions for this post"]').length;
    const shown = (el) => {
      const { width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0 && !el.closest('[hidden], [aria-hidden=true]');
    };
    const find = () => {
      const dialogs = [...document.querySelectorAll('[role=dialog]')].filter(shown);
      const commented = dialogs.filter((d) => d.querySelector('[role=article]')).pop();
      if (commented || !/\/(posts|permalink)\//.test(location.pathname)) return commented;
      return dialogs.filter((d) => actions(d) === 1).pop()
        ?? [...document.querySelectorAll('[role=main]')].find((m) => shown(m) && actions(m) === 1 && !m.querySelector('[role=feed]'));
    };
    const none = () => {
      window.__salishseaBox = null;
      say("Open the post you want to send, then click Send to SalishSea again.", button('Close', close));
    };
    if (!find()) { none(); return; }
    const hides = new RegExp(expanders, 'i');
    const buttons = (el) => [...el.querySelectorAll('[role=button]')];
    const text = (el) => (el.textContent ?? '').trim();

    const sort = buttons(find()).find((b) => /^(most relevant|newest)$/i.test(text(b)));
    if (sort) {
      say('Asking Facebook for all the comments…', button('Stop', close));
      sort.click();
      await sleep(1000);
      if (stopped) return;
      const all = [...document.querySelectorAll('[role=menuitem]')].find((m) => /^all comments/i.test(text(m)));
      if (all) {
        all.click();
        await sleep(2000);
        if (stopped) return;
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
    }

    const clicked = new WeakMap();
    const end = Date.now() + 300000;
    let last = -1, quiet = 0, progress = Date.now();
    while (Date.now() < end && Date.now() - progress < 30000) {
      if (stopped) return;
      const el = find();
      if (!el) { none(); return; }
      const hidden = buttons(el).filter((b) => hides.test(text(b)) && !(Date.now() - (clicked.get(b) ?? 0) < 5000));
      for (const b of hidden) { clicked.set(b, Date.now()); b.click(); }
      const open = el.querySelectorAll('[role=article]').length;
      const loading = [...el.querySelectorAll('[data-visualcompletion="loading-state"], [role=status][aria-label^="Loading"]')];
      loading[0]?.scrollIntoView({ block: 'center' });
      const waiting = loading.length || buttons(el).some((b) => hides.test(text(b)));
      if (open !== last) progress = Date.now();
      quiet = !hidden.length && !waiting && open === last ? quiet + 1 : 0;
      if (quiet >= 2) break;
      last = open;
      say(`Opening hidden comments: ${open} so far…`, button('Stop', close));
      await sleep(1500);
    }
    if (stopped) return;

    let data = '', takenAt = 0, count = 0;
    const take = async () => {
      const el = find();
      if (!el) return false;
      count = el.querySelectorAll('[role=article]').length;
      const now = new Date();
      const message = JSON.stringify({ v: 3, html: el.outerHTML, url: location.href, sent_at: now.toISOString() });
      const zipped = new Uint8Array(await new Response(new Blob([message]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
      let binary = '';
      for (let i = 0; i < zipped.length; i += 32768) binary += String.fromCharCode.apply(null, zipped.subarray(i, i + 32768));
      data = btoa(binary).replace(/[+]/g, '-').replace(/[/]/g, '_').replace(/=+$/, '');
      takenAt = now.getTime();
      return true;
    };
    const send = async () => {
      if (Date.now() - takenAt > 300000 && !await take()) { none(); return; }
      if (stopped) return;
      const opened = window.open(receive + '#post=' + data, '_blank', 'popup,width=720,height=640');
      if (opened) close();
      else say('Your browser blocked the SalishSea.io window. Allow pop-ups for facebook.com, then send again.', button(sendButton, send, true), button('Cancel', close));
    };
    if (!await take()) { none(); return; }
    if (stopped) return;
    say(count === 1 ? '1 comment is open.' : `${count} comments and replies are open.`, button(sendButton, send, true), button('Cancel', close));
  } catch (error) {
    window.__salishseaBox = null;
    say(`Something went wrong, and nothing was sent: ${error}`, button('Close', close));
  }
}
