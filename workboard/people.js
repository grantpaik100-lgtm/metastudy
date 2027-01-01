// What we call each other, with one colour each that stays the same whatever theme someone picked. Both come from the server after signing in.
import {profileFor,escapeProfile as esc} from './profiles.js';
export const colorOf=id=>profileFor(id).color||'nobody';
export const nick=(id,name)=>{const p=profileFor(id,name);return p.nick||p.displayName||name;};
export const nameTag=(id,name)=>`<span class="name-tag ${profileFor(id).color||''}" title="${esc(name)}">${esc(nick(id,name))}</span>`;
