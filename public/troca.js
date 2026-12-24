// Parte do service worker. As versões antigas do app não têm o aviso "Há uma versão nova" e só trocavam sozinhas:
// na primeira vez, esta entra sem esperar, como elas faziam. Daí em diante quem decide é a pessoa (src/update.ts).
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.has('aviso-de-versao').then(async (known) => {
      await caches.open('aviso-de-versao');
      if (!known && self.registration.active) await self.skipWaiting();
    }),
  );
});
