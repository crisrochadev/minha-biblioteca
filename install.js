'use strict';
(() => {
  const button = document.getElementById('install-button');
  const dialog = document.getElementById('install-dialog');
  const instructions = document.getElementById('install-instructions');
  if (!button || !dialog || !instructions) return;

  const modes = ['standalone', 'fullscreen', 'window-controls-overlay', 'minimal-ui']
    .map(mode => window.matchMedia('(display-mode: ' + mode + ')'));
  const isApp = () => navigator.standalone === true || modes.some(mode => mode.matches);
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  let deferredPrompt = null;
  let installedThisSession = false;
  let manualFallback = false;
  let prompting = false;

  function render() {
    button.hidden = installedThisSession || isApp() ||
      (!deferredPrompt && !isIOS && !manualFallback);
    button.disabled = prompting;
  }

  function showHelp() {
    instructions.textContent = isIOS
      ? 'No Safari, toque em Compartilhar, escolha Adicionar à Tela de Início e confirme. Depois, abra Minha Biblioteca pelo ícone.'
      : 'Abra o menu do navegador (⋮) e procure Instalar aplicativo ou Adicionar à tela inicial. Se a opção não estiver disponível, tente pelo Chrome.';
    if (!dialog.open) dialog.showModal();
  }

  // The browser emits this only when native installation is available.
  // Keep the single-use event until the user chooses to install.
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    if (installedThisSession || isApp()) return;
    deferredPrompt = event;
    manualFallback = false;
    render();
  });

  function installed() {
    installedThisSession = true;
    deferredPrompt = null;
    manualFallback = false;
    if (dialog.open) dialog.close();
    render();
  }
  window.addEventListener('appinstalled', installed);
  for (const mode of modes) {
    if (typeof mode.addEventListener === 'function') mode.addEventListener('change', render);
    else if (typeof mode.addListener === 'function') mode.addListener(render);
  }

  button.addEventListener('click', async () => {
    if (installedThisSession || isApp() || prompting) return;
    if (!deferredPrompt) {
      showHelp();
      return;
    }

    const prompt = deferredPrompt;
    deferredPrompt = null; // A prompt object cannot be reused.
    prompting = true;
    manualFallback = true;
    render();
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice?.outcome === 'accepted') installed();
    } catch {
      if (!installedThisSession && !isApp()) showHelp();
    } finally {
      prompting = false;
      render();
    }
  });
  render();
})();
