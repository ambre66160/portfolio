import { motionPreference } from './motion-preference.js';

// Le nom apparaît comme un reflet dans l'eau : une ondulation SVG qui se calme jusqu'à l'image nette.
function surfaceName() {
	const name = document.querySelector('[data-surfacing]');
	const displacement = document.querySelector('#surface-ripple feDisplacementMap');
	const turbulence = document.querySelector('#surface-ripple feTurbulence');
	if (!name || !displacement || !turbulence || motionPreference.matches) return;

	const duration = 1500;
	const start = performance.now();
	const easeOut = (t) => 1 - Math.pow(1 - t, 4);
	name.classList.add('is-surfacing');
	name.animate([{ opacity: 0, transform: 'translateY(0.12em)' }, { opacity: 1, transform: 'none' }], { duration: 900, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });

	function step(time) {
		const progress = Math.min(1, (time - start) / duration);
		const calm = 1 - easeOut(progress);
		displacement.setAttribute('scale', String(46 * calm));
		turbulence.setAttribute('baseFrequency', `${0.008 + 0.006 * calm} ${0.03 + 0.02 * calm}`);
		if (progress < 1) requestAnimationFrame(step);
		else name.classList.remove('is-surfacing');
	}
	requestAnimationFrame(step);
}

surfaceName();
