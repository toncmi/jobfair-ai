const TIME_ZONE = "Asia/Bangkok";

const count = new Intl.NumberFormat("th-TH");

export function formatCount(value: number) {
  return count.format(value);
}

export function formatUsd(value: number) {
  if (value > 0 && value < 0.001) return "ต่ำกว่า $0.001";
  return `$${value.toFixed(value > 0 && value < 0.1 ? 3 : 2)}`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024 ** 2) return `${Math.max(0, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export function formatSeconds(seconds: number) {
  if (seconds < 60) return `${seconds} วินาที`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} นาที ${rest} วินาที` : `${minutes} นาที`;
}

export function formatAgo(iso: string | null, now = Date.now()) {
  if (!iso) return "ยังไม่เคยเชื่อมต่อ";
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `เห็นล่าสุด ${seconds} วินาทีที่แล้ว`;
  if (seconds < 3600) return `เห็นล่าสุด ${Math.floor(seconds / 60)} นาทีที่แล้ว`;
  if (seconds < 86_400) return `เห็นล่าสุด ${Math.floor(seconds / 3600)} ชั่วโมงที่แล้ว`;
  return `เห็นล่าสุด ${formatDateTime(iso)}`;
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("th-TH", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("th-TH", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
