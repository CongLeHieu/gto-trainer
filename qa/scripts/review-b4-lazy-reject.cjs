// Review B-4 R-1: React.lazy caches a rejected import forever (no retry without a page reload).
const React = require('react');
let calls = 0;
const L = React.lazy(() => { calls++; return Promise.reject(new Error('Failed to fetch dynamically imported module')); });
const tryInit = () => { try { L._init(L._payload); return 'ok'; } catch (x) { return x instanceof Promise ? 'suspend' : 'throw:' + x.message; } };
(async () => {
  console.log('1st render:', tryInit());
  await new Promise((r) => setTimeout(r, 10));
  console.log('2nd render (after ErrorBoundary "Thử lại"):', tryInit());
  console.log('3rd render:', tryInit());
  console.log('factory calls:', calls);
})();
