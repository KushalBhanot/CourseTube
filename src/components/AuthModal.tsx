'use client';

import { createClient } from '@/lib/supabase-browser';

interface AuthModalProps {
  onClose: () => void;
  message?: string;
}

export default function AuthModal({ onClose, message }: AuthModalProps) {
  const supabase = createClient();

  const handleGoogleSignIn = async () => {
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <button style={styles.closeBtn} onClick={onClose}>
          ✕
        </button>
        <div style={styles.logo}>📺</div>
        <h2 style={styles.title}>Save your progress</h2>
        <p style={styles.subtitle}>
          {message ??
            'Sign in to save your schedule and track your progress across devices.'}
        </p>
        <button style={styles.googleBtn} onClick={handleGoogleSignIn}>
          <svg
            width='18'
            height='18'
            viewBox='0 0 18 18'
            style={{ flexShrink: 0 }}
          >
            <path
              fill='#4285F4'
              d='M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z'
            />
            <path
              fill='#34A853'
              d='M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z'
            />
            <path
              fill='#FBBC05'
              d='M3.964 10.707A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.707V4.961H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.039l3.007-2.332z'
            />
            <path
              fill='#EA4335'
              d='M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.961L3.964 7.293C4.672 5.163 6.656 3.58 9 3.58z'
            />
          </svg>
          Continue with Google
        </button>
        <p style={styles.fine}>No password needed. Free forever.</p>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(0,0,0,0.7)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
    backdropFilter: 'blur(4px)',
  },
  modal: {
    backgroundColor: '#1a1a1a',
    border: '1px solid #2a2a2a',
    borderRadius: 16,
    padding: '40px 32px',
    width: '100%',
    maxWidth: 380,
    textAlign: 'center',
    position: 'relative',
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 16,
    background: 'none',
    border: 'none',
    color: '#555',
    fontSize: 16,
    cursor: 'pointer',
  },
  logo: { fontSize: 40, marginBottom: 12 },
  title: { fontSize: 22, fontWeight: 700, margin: '0 0 8px', color: '#f0f0f0' },
  subtitle: {
    fontSize: 14,
    color: '#888',
    margin: '0 0 28px',
    lineHeight: 1.5,
  },
  googleBtn: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#fff',
    color: '#111',
    border: 'none',
    borderRadius: 8,
    padding: '12px 20px',
    fontWeight: 600,
    fontSize: 15,
    cursor: 'pointer',
  },
  fine: { fontSize: 12, color: '#444', marginTop: 16 },
};
