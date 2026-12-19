import { mount } from 'svelte';
import App from './App.svelte';
import '../src/app.css';
import '@fontsource/funnel-sans/400.css';
import '@fontsource/funnel-sans/700.css';
import '@fontsource/bricolage-grotesque/600.css';

mount(App, { target: document.getElementById('app')! });
