// This script and the viewer run only in the sandbox. No service handles cross the channel.
(() => {
  'use strict';
  function freeze(value) {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }

  function connect(event) {
    if (parent === self || event.source !== parent || event.data !== 'digital-me' || event.ports.length !== 1) return;
    window.removeEventListener('message', connect);
    const port = event.ports[0];
    port.onmessage = ({ data }) => {
      port.onmessage = null;
      const root = document.getElementById('portrait');
      root.replaceChildren();
      try {
        const dispose = mount(root, freeze(data));
        const size = new ResizeObserver(() => port.postMessage(Math.ceil(document.body.getBoundingClientRect().height)));
        size.observe(document.body);
        window.addEventListener('pagehide', () => {
          size.disconnect();
          port.close();
          dispose();
        }, { once: true });
      } catch {
        port.close();
        root.textContent = 'The view is unavailable. Return to your selection to read the answers.';
      }
    };
    port.postMessage('ready');
  }
  window.addEventListener('message', connect);
})();
