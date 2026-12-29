export default function LogoMark({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 128 128"
      className={className}
      role="img"
      aria-label="Baratinho"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient
          id="baratinho-logo-gradient"
          x1="16"
          y1="8"
          x2="112"
          y2="120"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#FF7A1A" />
          <stop offset="1" stopColor="#E64500" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="30" fill="url(#baratinho-logo-gradient)" />
      <path
        d="M46 54V45C46 34.8 54.1 27 64 27C73.9 27 82 34.8 82 45V54"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path
        d="M31 47C31 43.1 34.1 40 38 40H90C93.9 40 97 43.1 97 47L103.2 95.5C103.9 101.4 99.4 106.5 93.5 106.5H34.5C28.6 106.5 24.1 101.4 24.8 95.5L31 47Z"
        fill="#FFFFFF"
      />
      <path d="M64 58V87" stroke="#FF5A00" strokeWidth="10" strokeLinecap="round" />
      <path
        d="M50 74L64 88L78 74"
        fill="none"
        stroke="#FF5A00"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
