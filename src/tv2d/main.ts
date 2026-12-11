/**
 * Entry of the light office display (/tv2d, tv2d.html). A separate Vite entry from both the booking
 * app and the 3D /tv page: a kiosk on software rendering loads no three.js and no WebGL.
 */
import { mount } from 'svelte';
import '../app.css';
import './tv2d.css';
import Tv2d from './Tv2d.svelte';

const target = document.getElementById('tv2d');
if (!target) throw new Error('Missing #tv2d element');

const app = mount(Tv2d, { target });

export default app;
