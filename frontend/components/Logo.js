export default function Logo({ size = 36 }) {
  return (
    <span className="mark" style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62}>
        <path d="M6 22c4.4-9 15.6-9 20 0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="16" cy="12" r="2.2" fill="#e4b08a" />
      </svg>
    </span>
  );
}
