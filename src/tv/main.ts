/**
 * Entry of the office display (/tv, tv.html). A separate Vite entry: the booking
 * app's bundle does not load any of this. No service worker here: the display
 * must always show the live page.
 */
import { mount } from 'svelte';
import '../app.css';
import './tv.css';
import Tv from './Tv.svelte';

const target = document.getElementById('tv');
if (!target) throw new Error('Missing #tv element');

// The wall display is read-only and unattended: no context menu, no text selection.
document.addEventListener('contextmenu', (event) => event.preventDefault());

const app = mount(Tv, { target });

export default app;
