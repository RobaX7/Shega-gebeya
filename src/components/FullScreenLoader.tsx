export default function FullScreenLoader() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-canvas">
      <img
        src="/logo-v2.png"
        alt="Shega Gebeya"
        className="w-28 h-28 rounded-3xl object-cover"
      />
    </div>
  );
}
