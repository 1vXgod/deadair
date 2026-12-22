/**
 * The screen for a crash: a message and a reload button. Loaded before the app and independent
 * of it, so that it also works when the app can't even start (that used to be a white page).
 */
(() => {
  const TEXT = {
    en: {
      title: 'The game has stopped',
      text: 'Something went wrong. Reload to start again. If you were in a round, you go back into it.',
      reload: 'Reload',
    },
    sq: {
      title: 'Loja u ndal',
      text: 'Diçka shkoi keq. Ringarkoje për të filluar përsëri. Nëse ishe në një raund, kthehesh në të.',
      reload: 'Ringarko',
    },
  };

  function language() {
    let chosen = null;
    try {
      chosen = localStorage.getItem('deadair.language');
    } catch {
      // Not available in some privacy modes.
    }
    return (chosen ?? navigator.language).toLowerCase().startsWith('sq') ? 'sq' : 'en';
  }

  function element(tag, style, text = '') {
    const node = document.createElement(tag);
    node.style.cssText = style;
    node.textContent = text;
    return node;
  }

  let screen = null;

  /** Shows the screen; returns a function that takes it away again. */
  window.deadairCrash = (error) => {
    if (!screen) {
      const lang = language();
      const t = TEXT[lang];
      const display = "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif";
      screen = element(
        'div',
        'position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;align-items:center;' +
          'justify-content:center;gap:20px;padding:24px;overflow:auto;background:#0b0d10;color:#e7e9ee;' +
          'text-align:center;font:400 17px/1.5 Barlow,system-ui,sans-serif',
      );
      screen.lang = lang;
      screen.setAttribute('role', 'alertdialog');
      screen.setAttribute('aria-labelledby', 'crash-title');
      const logo = element('img', 'width:88px;height:88px');
      logo.src = '/favicon.svg';
      logo.alt = '';
      const title = element(
        'h1',
        `margin:0;color:inherit;font:700 44px/1.1 ${display};letter-spacing:.03em;text-transform:uppercase`,
        t.title,
      );
      title.id = 'crash-title';
      const button = element(
        'button',
        `padding:14px 44px;border:0;border-radius:3px;background:#2c6fd8;color:#fff;cursor:pointer;` +
          `font:700 24px/1.1 ${display};letter-spacing:.05em;text-transform:uppercase`,
        t.reload,
      );
      button.type = 'button';
      button.addEventListener('click', () => location.reload());
      screen.append(
        logo,
        title,
        element('p', 'margin:0;max-width:460px;color:#b9bfc9', t.text),
        button,
        // For whoever has to find the cause.
        element(
          'code',
          'max-width:min(760px,100%);color:#929aa6;font-size:13px;overflow-wrap:anywhere',
          String(error).slice(0, 400),
        ),
      );
      document.body.append(screen);
      if (document.pointerLockElement) document.exitPointerLock();
      button.focus();
    }
    return () => {
      screen?.remove();
      screen = null;
    };
  };

  // An error that leaves the page empty: a file is broken or missing, or React gave up.
  // Capture: a file that fails to load reports it on its own <script> only.
  window.addEventListener(
    'error',
    (event) => {
      const file = event instanceof ErrorEvent ? event.filename : event.target?.src;
      // Browser extensions fail too; that is not our problem.
      if (!file?.startsWith(location.origin)) return;
      setTimeout(() => {
        if (document.getElementById('root')?.childElementCount) return;
        window.deadairCrash(event.error ?? event.message ?? `Could not load ${file}`);
      });
    },
    true,
  );
})();
