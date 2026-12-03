import { Navigate, useLocation } from 'react-router-dom'
import { useUser } from '../context/UserContext'

export default function ProtectedRoute({ children }) {
  const { currentUser, loadingUser } = useUser()
  const location = useLocation()
  if (loadingUser) {
    return <main className="mx-auto max-w-3xl px-6 py-24 text-center text-zinc-400" aria-busy="true">Restoring your session…</main>
  }
  if (!currentUser) return <Navigate to="/login" replace state={{ from: location }} />
  return children
}
