import { useState } from 'react'
import { Crosshair, Menu, X, Zap } from 'lucide-react'
import { Link, NavLink } from 'react-router-dom'
import { useUser } from '../context/UserContext'

const links = [
  { to: '/', label: 'Arena', end: true },
  { to: '/verify', label: 'Verify Feed' },
  { to: '/leaderboard', label: 'Leaderboard' },
  { to: '/create', label: '+ New Stake' },
]

function navClass({ isActive }) {
  return `rounded-lg px-3 py-2 text-sm font-bold transition ${
    isActive ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'
  }`
}

export default function Navbar() {
  const { currentUser, loadingUser, logout, sessionError } = useUser()
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutBusy, setLogoutBusy] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  const closeMenu = () => setMenuOpen(false)
  const onLogout = async () => {
    setLogoutBusy(true)
    setLogoutError('')
    try {
      await logout()
      closeMenu()
    } catch (error) {
      setLogoutError(error.message)
    } finally {
      setLogoutBusy(false)
    }
  }

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#050507]/90 backdrop-blur">
        <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6" aria-label="Main navigation">
          <Link to="/" onClick={closeMenu} className="flex items-center gap-2 text-lg font-black tracking-tight">
            <span className="grid size-8 place-items-center rounded-lg bg-emerald-500 text-black">
              <Crosshair size={18} />
            </span>
            ProofStake
          </Link>

          <div className="hidden items-center gap-1 md:flex">
            {links.map(link => (
              <NavLink key={link.to} to={link.to} end={link.end} className={navClass}>
                {link.label}
              </NavLink>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {loadingUser ? (
              <span className="hidden h-9 w-24 animate-pulse rounded-lg bg-zinc-900 sm:block" aria-label="Loading session" />
            ) : currentUser ? (
              <>
                <span className="hidden rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-sm font-bold text-amber-300 sm:block">
                  <Zap className="mr-1 inline size-3" />
                  <span className="tabular-nums">{currentUser.stakes_balance}</span> Stakes
                </span>
                <span className="hidden max-w-36 truncate text-sm font-bold sm:block">{currentUser.username}</span>
                <button
                  type="button"
                  disabled={logoutBusy}
                  onClick={onLogout}
                  className="rounded-lg border border-zinc-700 px-3 py-2 text-sm font-bold hover:bg-zinc-900 disabled:opacity-60"
                >
                  {logoutBusy ? 'Logging out…' : 'Log out'}
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="rounded-lg border border-zinc-700 px-3 py-2 text-sm font-bold hover:bg-zinc-900">
                  Log in
                </Link>
                <Link to="/signup" className="rounded-lg bg-emerald-500 px-3 py-2 text-sm font-bold text-black hover:bg-emerald-400">
                  Sign up
                </Link>
              </>
            )}
            <button
              type="button"
              className="grid size-9 place-items-center rounded-lg text-zinc-300 hover:bg-zinc-900 md:hidden"
              onClick={() => setMenuOpen(open => !open)}
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
        </nav>

        {menuOpen && (
          <div className="grid gap-1 border-t border-zinc-800 px-4 py-3 md:hidden">
            {links.map(link => (
              <NavLink key={link.to} to={link.to} end={link.end} onClick={closeMenu} className={navClass}>
                {link.label}
              </NavLink>
            ))}
            {!loadingUser && (currentUser ? (
              <>
                <span className="px-3 py-2 text-sm font-bold text-amber-300">
                  <Zap className="mr-1 inline size-3" />
                  <span className="tabular-nums">{currentUser.stakes_balance}</span> Stakes
                </span>
                <button type="button" disabled={logoutBusy} onClick={onLogout} className="button-secondary text-left">
                  {logoutBusy ? 'Logging out…' : 'Log out'}
                </button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={closeMenu} className={navClass}>Log in</Link>
                <Link to="/signup" onClick={closeMenu} className={navClass}>Sign up</Link>
              </>
            ))}
          </div>
        )}
      </header>

      {(sessionError || logoutError) && (
        <div className="mx-auto max-w-7xl px-4 pt-3 sm:px-6" role="alert">
          <p className="errorbox">{sessionError || logoutError}</p>
        </div>
      )}
    </>
  )
}
