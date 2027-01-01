// The only script index.html loads. iPhones with an older Safari can run a file before the shared
// sign-in check (transport.js) has finished when two scripts ask for it at once, which left a blank page.
// Loading one after another avoids that, and a failure is now written on the page instead of leaving it empty.
try{
  await import('./transport.js');
  await import('./app.js');
  window.__opened=true;
}catch(error){console.error(error);window.__openFailed?.(error);}
if(window.__opened)import('./companion.js').catch(error=>console.error(error));
