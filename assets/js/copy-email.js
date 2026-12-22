// Copier l'adresse e-mail en un clic. Le bouton reste caché sans presse-papiers :
// l'adresse, elle, est toujours affichée et cliquable.
const buttons = document.querySelectorAll('[data-copy-email]');
const status = document.querySelector('[data-copy-status]');

if (navigator.clipboard && window.isSecureContext) {
	buttons.forEach((button) => {
		const label = button.textContent;
		let timer = 0;
		button.hidden = false;
		button.addEventListener('click', async () => {
			try {
				await navigator.clipboard.writeText(button.dataset.copyEmail);
				button.textContent = 'Copiée';
				button.classList.remove('is-copied');
				void button.offsetWidth; // relance l'onde à chaque clic
				button.classList.add('is-copied');
				if (status) status.textContent = 'Adresse e-mail copiée dans le presse-papiers.';
			} catch {
				if (status) status.textContent = 'La copie n’a pas fonctionné : sélectionnez l’adresse à la main.';
				return;
			}
			clearTimeout(timer);
			timer = setTimeout(() => {
				button.textContent = label;
				button.classList.remove('is-copied');
				if (status) status.textContent = '';
			}, 2400);
		});
	});
}
