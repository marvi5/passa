// Udaje apkę na iPhone'a: wiadomości Passy trafiają do ramki telefonu.
// iPhone nie pokazuje pasków przewijania.
document.head.insertAdjacentHTML('beforeend', '<style>::-webkit-scrollbar{display:none}*{scrollbar-width:none}</style>');
window.passaCan = ['clipboard'];
window.webkit = { messageHandlers: { passa: { postMessage: (m) => window.parent.fromPassa?.(JSON.parse(JSON.stringify(m))) } } };
