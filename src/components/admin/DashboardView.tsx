"use client";

import {Operations} from "./Operations";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Dashboard, DashboardRange } from "@/lib/admin/dashboard";
import { JOB_LABELS, STATUS_LABELS } from "@/lib/admin/labels";
import { adminFetch, errorText } from "./client";
import {
  formatAgo,
  formatBytes,
  formatCount,
  formatSeconds,
  formatTime,
  formatUsd,
} from "./format";

const REFRESH_MS = 15_000;

type Station = Dashboard["stations"][number];

function StationState({ station }: { station: Station }) {
  if (!station.registered) {
    return (
      <span className="adm-state adm-state--problem">
        <span>ยังไม่ได้ลงทะเบียนเครื่อง</span>
      </span>
    );
  }
  if (!station.responding) {
    return (
      <span className="adm-state adm-state--problem">
        <span>ไม่ตอบสนอง</span>
      </span>
    );
  }
  if (!station.enabled) return <span className="adm-state adm-state--off">ปิดกิจกรรมอยู่</span>;
  return <span className="adm-state">เปิดอยู่</span>;
}

function Stub({ station, now }: { station: Station; now: number }) {
  const overBudget = station.budgetLimitUsd !== null && station.spentUsd >= station.budgetLimitUsd;
  return (
    <article className="adm-stub" data-station={station.code}>
      <h2 className="adm-stub__head">
        <b>{station.stationNumber}</b>
        <span>{station.name}</span>
      </h2>
      <div className="adm-stub__body">
        <StationState station={station} />
        <span className="adm-stub__seen">{formatAgo(station.lastSeenAt, now)}</span>
        <p className="adm-stub__big num">
          {formatCount(station.visitors)}
          <small>คน</small>
        </p>
        <dl>
          <dt>ผลงานสำเร็จ</dt>
          <dd>{formatCount(station.succeeded)}</dd>
          <dt>ล้มเหลว</dt>
          <dd className={station.failed > 0 ? "adm-flag" : undefined}>{formatCount(station.failed)}</dd>
          <dt>เวลาสร้างเฉลี่ย</dt>
          <dd>{station.avgSeconds === null ? "ยังไม่มี" : formatSeconds(station.avgSeconds)}</dd>
          <dt>ค่าใช้จ่าย</dt>
          <dd>{formatUsd(station.costUsd)}</dd>
          <dt>งบ (ทั้งงาน)</dt>
          <dd className={overBudget ? "adm-flag" : undefined}>
            {station.budgetLimitUsd === null
              ? "ไม่จำกัด"
              : `${formatUsd(station.spentUsd)} จาก ${formatUsd(station.budgetLimitUsd)}`}
          </dd>
        </dl>
      </div>
    </article>
  );
}

function Budget({ stations }: { stations: Station[] }) {
  const limited = stations.filter((station) => station.budgetLimitUsd !== null);
  const spent = stations.reduce((sum, station) => sum + station.spentUsd, 0);
  const limit = limited.reduce((sum, station) => sum + (station.budgetLimitUsd ?? 0), 0);
  const over = limited.filter((station) => station.spentUsd >= (station.budgetLimitUsd ?? 0));
  const share = limit > 0 ? Math.min(1, spent / limit) : 0;

  return (
    <div>
      <h2>ค่าใช้จ่าย API ทั้งงาน</h2>
      <p className="num">
        {formatUsd(spent)}
        {limit > 0 && <span className="adm-note"> จากงบ {formatUsd(limit)}</span>}
      </p>
      {limit > 0 && (
        <div className={`adm-meter${over.length ? " adm-meter--over" : ""}`} aria-hidden="true">
          <span style={{ width: `${share * 100}%` }} />
        </div>
      )}
      <p>
        {limited.length === 0
          ? "ยังไม่ได้ตั้งงบให้สถานีใด ตั้งได้ที่หน้าสถานี"
          : over.length > 0
            ? `เกินงบ: ${over.map((station) => `สถานี ${station.stationNumber}`).join(", ")} สถานีนี้รับงานใหม่ไม่ได้`
            : `ตั้งงบไว้ ${limited.length} จาก ${stations.length} สถานี`}
      </p>
    </div>
  );
}

function Jobs({ jobs, rangeLabel }: { jobs: Dashboard["jobs"]; rangeLabel: string }) {
  const queue = jobs.queue;
  return (
    <div>
      <h2>งานเบื้องหลัง</h2>
      <p className="num">
        รอ {formatCount(jobs.pending)} ทำอยู่ {formatCount(jobs.running)}
      </p>
      <p>
        ล้มเหลว{rangeLabel} {formatCount(jobs.failed)} งาน
      </p>
      {queue === null ? (
        <p className="adm-state adm-state--problem">
          <span>ติดต่อคิวงานไม่ได้</span>
        </p>
      ) : queue.workers === 0 ? (
        <p className="adm-state adm-state--problem">
          <span>ไม่มีตัวประมวลผลทำงานอยู่ งานใหม่จะค้าง</span>
        </p>
      ) : (
        <p>ตัวประมวลผลทำงานอยู่ {queue.workers}</p>
      )}
    </div>
  );
}

function Storage({ storage }: { storage: Dashboard["storage"] }) {
  const lowSpace = storage.freeBytes !== null && storage.totalBytes !== null && storage.freeBytes / storage.totalBytes < 0.1;
  return (
    <div>
      <h2>พื้นที่จัดเก็บไฟล์</h2>
      <p className="num">{formatBytes(storage.storedBytes)}</p>
      <p>
        {storage.freeBytes === null || storage.totalBytes === null ? (
          "อ่านพื้นที่ดิสก์ไม่ได้"
        ) : lowSpace ? (
          <span className="adm-state adm-state--problem">
            <span>
              ดิสก์เหลือ {formatBytes(storage.freeBytes)} จาก {formatBytes(storage.totalBytes)}
            </span>
          </span>
        ) : (
          `ดิสก์ว่าง ${formatBytes(storage.freeBytes)} จาก ${formatBytes(storage.totalBytes)}`
        )}
      </p>
      {storage.retentionHours !== null && <p>ลบผลงานอัตโนมัติหลัง {storage.retentionHours} ชั่วโมง</p>}
    </div>
  );
}

export function DashboardView({ privacyMissing = false }: { privacyMissing?: boolean }) {
  const [range, setRange] = useState<DashboardRange>("today");
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setData(await adminFetch<Dashboard>(`/api/admin/dashboard?range=${range}`));
      setNow(Date.now());
      setError(null);
    } catch (caught) {
      setError(errorText(caught));
    }
  }, [range]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const rangeLabel = range === "today" ? "วันนี้" : "ทั้งงาน";

  return (
    <main className="adm-page">
      <div className="adm-page__head">
        <h1>ภาพรวม{rangeLabel}</h1>
        {data && <p>อัปเดต {formatTime(data.generatedAt)} รีเฟรชเองทุก 15 วินาที</p>}
        <div className="adm-segment" role="group" aria-label="ช่วงเวลา">
          <button type="button" aria-pressed={range === "today"} onClick={() => setRange("today")}>
            วันนี้
          </button>
          <button type="button" aria-pressed={range === "all"} onClick={() => setRange("all")}>
            ทั้งงาน
          </button>
        </div>
      </div>

      {privacyMissing && (
        <p className="adm-error" role="alert">
          ยังไม่ได้ใส่ชื่อผู้ควบคุมข้อมูลและช่องทางติดต่อ หน้าจอขอความยินยอมจึงบอกผู้เข้าร่วมให้ถามเจ้าหน้าที่แทน{" "}
          <Link href="/admin/privacy" style={{ color: "inherit", textDecoration: "underline" }}>
            ใส่ข้อมูลที่หน้าข้อมูลส่วนบุคคล
          </Link>
        </p>
      )}

      {error && (
        <p className="adm-error" role="alert">
          {error}
        </p>
      )}

      {data && (
        <>
          <Operations data={data}/>
          <section className="adm-stubs" aria-label="สถานีทั้ง 4">
            {data.stations.map((station) => (
              <Stub key={station.code} station={station} now={now} />
            ))}
          </section>

          <section className="adm-system" aria-label="ระบบ">
            <Budget stations={data.stations} />
            <Jobs jobs={data.jobs} rangeLabel={rangeLabel} />
            <Storage storage={data.storage} />
          </section>

          <section className="adm-section">
            <div className="adm-section__head">
              <h2>งานล่าสุด</h2>
              <p>20 งานล่าสุด{rangeLabel} ไม่แสดงข้อมูลของผู้เข้าร่วม</p>
            </div>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>เวลา</th>
                    <th>สถานี</th>
                    <th>งาน</th>
                    <th>สถานะ</th>
                    <th className="r">ใช้เวลา</th>
                    <th className="r">ค่าใช้จ่าย</th>
                    <th>รหัสข้อผิดพลาด</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.length === 0 && (
                    <tr>
                      <td colSpan={7} className="adm-empty">
                        ยังไม่มีงาน{rangeLabel}
                      </td>
                    </tr>
                  )}
                  {data.recent.map((job) => {
                    const station = data.stations.find((item) => item.stationNumber === job.stationNumber);
                    return (
                      <tr key={job.id}>
                        <td className="num">{formatTime(job.createdAt)}</td>
                        <td>
                          <span className="adm-chip" data-station={station?.code}>
                            <i aria-hidden="true" />
                            {job.stationNumber} {station?.name}
                          </span>
                        </td>
                        <td>{JOB_LABELS[job.type] ?? job.type}</td>
                        <td>
                          {job.status === "FAILED" ? (
                            <span className="adm-failed">
                              <span>{STATUS_LABELS.FAILED}</span>
                            </span>
                          ) : (
                            (STATUS_LABELS[job.status] ?? job.status)
                          )}
                        </td>
                        <td className="r">{job.seconds === null ? "" : formatSeconds(job.seconds)}</td>
                        <td className="r">{job.costUsd > 0 ? formatUsd(job.costUsd) : ""}</td>
                        <td>{job.errorCode ?? ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
