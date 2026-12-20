export default function FullScreenLoader() {
  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-canvas">
      <img
        src="/melaseek-mark.svg"
        alt="Shega Gebeya"
        className="h-28 w-28 rounded-3xl object-cover"
      />
      <p className="text-[17px] font-semibold tracking-tight text-fg">Shega Gebeya</p>
    </div>
  );
}
