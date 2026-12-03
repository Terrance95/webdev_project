import { useMemo, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useUser } from '../context/UserContext'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const usernamePattern = /^[A-Za-z0-9_]{3,24}$/
const criteria = [
  ['At least 8 characters', password => password.length >= 8],
  ['One uppercase letter', password => /[A-Z]/.test(password)],
  ['One lowercase letter', password => /[a-z]/.test(password)],
  ['One number', password => /\d/.test(password)],
  ['One special character', password => /[^A-Za-z0-9]/.test(password)],
  ['No more than 72 UTF-8 bytes', password => new TextEncoder().encode(password).length <= 72],
]

export default function AuthPage({ mode }) {
  const isSignup = mode === 'signup'
  const { currentUser, loadingUser, login, signup } = useUser()
  const navigate = useNavigate()
  const location = useLocation()
  const requestedPath = location.state?.from?.pathname
  const redirectTo = typeof requestedPath === 'string' &&
    requestedPath.startsWith('/') &&
    !requestedPath.startsWith('//') &&
    !['/login', '/signup'].includes(requestedPath)
    ? requestedPath
    : '/'
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const passwordChecks = useMemo(
    () => criteria.map(([label, test]) => ({ label, valid: test(password) })),
    [password],
  )
  const strength = passwordChecks.filter(item => item.valid).length

  if (loadingUser) return <main className="mx-auto max-w-3xl px-6 py-24 text-center text-zinc-400">Restoring your session…</main>
  if (currentUser) return <Navigate to={redirectTo} replace />

  const submit = async event => {
    event.preventDefault()
    setError('')
    if (isSignup) {
      if (!emailPattern.test(email.trim()) || email.trim().length > 254) {
        setError('Enter a valid email address.')
        return
      }
      if (!usernamePattern.test(username.trim())) {
        setError('Username must be 3–24 characters using letters, numbers, or underscores.')
        return
      }
      const failedCriterion = passwordChecks.find(item => !item.valid)
      if (failedCriterion) {
        setError(`Password requirement: ${failedCriterion.label.toLowerCase()}.`)
        return
      }
    } else if (!identifier.trim() || !password) {
      setError('Enter your email or username and password.')
      return
    }

    setBusy(true)
    try {
      if (isSignup) await signup({ email, username, password })
      else await login({ identifier, password })
      navigate(redirectTo, { replace: true })
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto max-w-md px-5 py-12 sm:py-16">
      <div className="rounded-2xl border border-zinc-800 bg-[#0d0f14] p-6 sm:p-8">
        <p className="eyebrow">{isSignup ? 'CREATE PLAYER ACCOUNT' : 'PLAYER SESSION'}</p>
        <h1 className="mt-3 text-3xl font-black">{isSignup ? 'Join the Arena.' : 'Welcome back.'}</h1>
        <p className="mt-2 text-sm text-zinc-400">
          {isSignup ? 'Start with 500 Stakes and prove your consistency.' : 'Sign in to pick up your streak.'}
        </p>

        <form onSubmit={submit} className="mt-7 space-y-4" noValidate>
          {isSignup ? (
            <>
              <label className="block text-sm font-bold">
                Email
                <input
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  className="field mt-2"
                  placeholder="you@example.com"
                />
              </label>
              <label className="block text-sm font-bold">
                Username
                <input
                  autoComplete="username"
                  maxLength={24}
                  minLength={3}
                  required
                  value={username}
                  onChange={event => setUsername(event.target.value)}
                  className="field mt-2"
                  placeholder="your_username"
                />
                <span className="mt-1 block text-xs font-normal text-zinc-500">3–24 letters, numbers, or underscores.</span>
              </label>
            </>
          ) : (
            <label className="block text-sm font-bold">
              Email or username
              <input
                autoComplete="username"
                required
                value={identifier}
                onChange={event => setIdentifier(event.target.value)}
                className="field mt-2"
                placeholder="you@example.com or username"
              />
            </label>
          )}

          <label className="block text-sm font-bold">
            Password
            <span className="relative mt-2 block">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                maxLength={72}
                required
                value={password}
                onChange={event => setPassword(event.target.value)}
                className="field pr-12"
                placeholder="Enter your password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(value => !value)}
                className="absolute inset-y-0 right-0 grid w-11 place-items-center text-zinc-400 hover:text-white"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>

          {isSignup && (
            <div aria-live="polite">
              <div className="mb-2 flex gap-1" aria-label={`Password strength: ${strength} of ${passwordChecks.length} requirements met`}>
                {passwordChecks.map(item => (
                  <span key={item.label} className={`h-1.5 flex-1 rounded-full ${item.valid ? 'bg-emerald-400' : 'bg-zinc-700'}`} />
                ))}
              </div>
              <ul className="grid grid-cols-2 gap-1 text-xs text-zinc-500">
                {passwordChecks.map(item => (
                  <li key={item.label} className={item.valid ? 'text-emerald-400' : ''}>
                    {item.valid ? '✓' : '·'} {item.label}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {error && <p className="errorbox" role="alert">{error}</p>}
          <button type="submit" disabled={busy} className="button-primary w-full">
            {busy ? (isSignup ? 'Creating account…' : 'Logging in…') : (isSignup ? 'Create account' : 'Log in')}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-zinc-400">
          {isSignup ? 'Already have an account?' : 'New to ProofStake?'}{' '}
          <Link
            to={isSignup ? '/login' : '/signup'}
            state={location.state}
            className="font-bold text-emerald-400 hover:text-emerald-300"
          >
            {isSignup ? 'Log in' : 'Create an account'}
          </Link>
        </p>
      </div>
    </main>
  )
}
