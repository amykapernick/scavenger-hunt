import { Component, lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Link, RouterProvider } from 'react-router';
import { useRegisterSW } from 'virtual:pwa-register/react';
import '@fontsource-variable/bricolage-grotesque';
import './styles.css';
import './player/install';
import Home from './player/Home';
import Play from './player/Play';

const Admin = lazy(() => import('./admin/Admin'));

const Update = () => {
	const { needRefresh: [need, setNeed], updateServiceWorker } = useRegisterSW();
	return need ? <div className="update" role="status">A new version is ready. <button type="button" className="link" onClick={() => void updateServiceWorker(true)}>Update now</button> <button type="button" className="link" onClick={() => setNeed(false)}>Later</button></div> : null;
};

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	state = { failed: false };
	static getDerivedStateFromError() { return { failed: true }; }
	render() {
		return this.state.failed ? <main className="page"><h1>Something went wrong</h1><p>Your progress is saved on this device.</p><button type="button" className="btn btn-primary" onClick={() => location.reload()}>Reload</button></main> : this.props.children;
	}
}
const page = (el: ReactNode) => <Boundary><Suspense fallback={<main className="page"><p>Loading…</p></main>}>{el}</Suspense></Boundary>;
const router = createBrowserRouter([
	{ path: '/', element: page(<Home />) },
	{ path: '/join/:code', element: page(<Home />) },
	{ path: '/signup/:code', element: page(<Home signup />) },
	{ path: '/play/:teamId', element: page(<Play />) },
	{ path: '/admin/*', element: page(<Admin />) },
	{ path: '/code/*', element: page(<main className="page"><h1>You found a code!</h1><p>Open your hunt and scan this with the Scan button in the challenge.</p><Link to="/">Open the app</Link></main>) },
	{ path: '*', element: page(<main className="page"><h1>Page not found</h1><Link to="/">Go home</Link></main>) },
]);

createRoot(document.getElementById('root')!).render(<StrictMode><Update /><RouterProvider router={router} /></StrictMode>);
