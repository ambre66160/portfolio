import { motionPreference } from './motion-preference.js';

// Jour ou nuit sur l'étang. Le choix est posé avant le premier rendu par theme-init.js
// (attribut data-theme sur <html>) ; ce module le bascule et prévient l'eau et les koïs.

const STORAGE_KEY = 'pond-theme';
const THEME_COLOURS = { day: '#bfeee6', night: '#0d1c26' };
const listeners = new Set();
const root = document.documentElement;

export const isNight = () => root.dataset.theme === 'night';

// Le rappel reçoit (nuit, instantané) : instantané quand une transition de vue couvre déjà le passage.
export function onThemeChange(callback) {
	listeners.add(callback);
	return () => listeners.delete(callback);
}

function apply(theme, instant, persist = true) {
	root.dataset.theme = theme;
	document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOURS[theme]);
	if (persist) try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* navigation privée : le choix vaut pour la page */ }
	syncThemeToggles();
	listeners.forEach((callback) => callback(theme === 'night', instant));
}

export function syncThemeToggles() {
	const night = isNight();
	document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
		button.setAttribute('aria-pressed', String(night));
		button.setAttribute('aria-label', night ? 'Passer en mode jour' : 'Passer en mode nuit');
		button.title = night ? 'Mode jour' : 'Mode nuit';
	});
}

// La nuit tombe en cercle depuis le bouton, comme une onde ; sinon un simple fondu des couleurs.
function toggleTheme(origin) {
	const next = isNight() ? 'day' : 'night';
	if (motionPreference.matches || !document.startViewTransition) {
		root.classList.add('is-theme-fading');
		apply(next, motionPreference.matches);
		window.setTimeout(() => root.classList.remove('is-theme-fading'), 700);
		return;
	}
	const bounds = origin.getBoundingClientRect();
	const x = bounds.left + bounds.width / 2;
	const y = bounds.top + bounds.height / 2;
	const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
	root.classList.add('is-theme-switching');
	const transition = document.startViewTransition(() => apply(next, true));
	transition.ready.then(() => {
		root.animate(
			{ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
			{ duration: 820, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
		);
	}).catch(() => {});
	transition.finished.finally(() => root.classList.remove('is-theme-switching'));
}

document.addEventListener('click', (event) => {
	const button = event.target instanceof Element && event.target.closest('[data-theme-toggle]');
	if (button) toggleTheme(button);
});

// Sans choix enregistré, l'étang suit le réglage du système.
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (event) => {
	let stored = null;
	try { stored = localStorage.getItem(STORAGE_KEY); } catch { /* rien */ }
	if (!stored) apply(event.matches ? 'night' : 'day', false, false);
});
