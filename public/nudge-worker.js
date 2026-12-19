// Imported by the existing Workbox service worker. A local sign-out invalidates even queued pushes.
async function currentTarget(target) {
	const cache = await caches.open("handshake-push");
	const binding = await cache.match("/nudge-target");
	return !!binding && (await binding.text()) === target;
}

self.addEventListener("push", (event) => {
	event.waitUntil(
		(async () => {
			const { group, tag, target } = event.data.json();
			if (!/^[0-9a-f-]{36}$/.test(group) || !(await currentTarget(target))) return;
			await self.registration.showNotification("Handshake", {
				body: "You received a nudge. Tap to view your balance.",
				tag,
				data: { group, target },
			});
		})()
	);
});

self.addEventListener("notificationclick", (event) => {
	const { group, target } = event.notification.data;
	event.notification.close();
	event.waitUntil(
		(async () => {
			if (!(await currentTarget(target))) return;
			const url = new URL("/groups/" + group + "?tab=balances", self.location.origin);
			const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
			const existing = windows.find((client) => client.url === url.href);
			if (existing) await existing.focus();
			else await self.clients.openWindow(url.href);
		})()
	);
});
