// Posé dans <head> avant tout rendu : l'étang s'ouvre directement de jour ou de nuit, sans éclair.
(function () {
	var theme = null;
	try { theme = localStorage.getItem('pond-theme'); } catch (error) { /* navigation privée */ }
	if (theme !== 'night' && theme !== 'day') {
		theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day';
	}
	document.documentElement.dataset.theme = theme;
	if (theme === 'night') {
		var meta = document.querySelector('meta[name="theme-color"]');
		if (meta) meta.setAttribute('content', '#0d1c26');
	}
})();
