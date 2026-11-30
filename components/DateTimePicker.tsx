
'use client';

import { useMemo, useState } from 'react';

type Props = {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  label?: string;
  includeTime?: boolean;
};

const TIME_ZONE = 'Africa/Cairo';

const monthNames = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
];

const week = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];

const pad = (n: number) => String(n).padStart(2, '0');

// استخراج أجزاء التاريخ والوقت حسب توقيت القاهرة
const getCairoParts = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);

  const get = (type: string) =>
    Number(parts.find(p => p.type === type)?.value || 0);

  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute')
  };
};

// استخدام UTC كوسيلة لحفظ أجزاء التاريخ المحلية
// بدون التأثر بتوقيت الجهاز
const makeDate = (
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0
) => new Date(Date.UTC(year, month - 1, day, hour, minute));

const cairoNow = () => {
  const p = getCairoParts(new Date());
  return makeDate(p.year, p.month, p.day, p.hour, p.minute);
};

const parse = (value: string) => {
  if (!value) return cairoNow();

  // لو القيمة تحتوي على توقيت عالمي أو فرق توقيت
  // نحولها أولاً إلى توقيت القاهرة
  if (/(Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    const instant = new Date(value);

    if (!Number.isNaN(instant.getTime())) {
      const p = getCairoParts(instant);
      return makeDate(
        p.year,
        p.month,
        p.day,
        p.hour,
        p.minute
      );
    }
  }

  // القيم بدون منطقة زمنية تعتبر توقيت القاهرة مباشرة
  const [date, time = '00:00'] = value.split('T');
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);

  return makeDate(
    year,
    month,
    day,
    hour || 0,
    minute || 0
  );
};

const localValue = (date: Date) =>
  `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;

export default function DateTimePicker({
  value = '',
  onChange,
  placeholder = 'اختار التاريخ',
  required = false,
  label,
  includeTime = true
}: Props) {
  const selected = parse(value);

  const [open, setOpen] = useState(false);

  const [view, setView] = useState(() =>
    makeDate(
      selected.getUTCFullYear(),
      selected.getUTCMonth() + 1,
      1
    )
  );

  const cells = useMemo(() => {
    const first = makeDate(
      view.getUTCFullYear(),
      view.getUTCMonth() + 1,
      1
    ).getUTCDay();

    const count = makeDate(
      view.getUTCFullYear(),
      view.getUTCMonth() + 2,
      0
    ).getUTCDate();

    return [
      ...Array(first).fill(null),
      ...Array.from({ length: count }, (_, i) => i + 1)
    ];
  }, [view]);

  const dateText = value
    ? selected.toLocaleDateString('ar-EG', {
        timeZone: 'UTC',
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      })
    : '';

  const timeText = value
    ? `${pad(selected.getUTCHours())}:${pad(selected.getUTCMinutes())}`
    : '09:00';

  const today = cairoNow();

  const commit = (date: Date, time = timeText) => {
    const [hour, minute] = time.split(':').map(Number);

    date.setUTCHours(hour || 0, minute || 0, 0, 0);

    onChange(localValue(date));
  };

  return (
    <div className="date-picker-wrap">
      <button
        type="button"
        className={`date-picker-trigger ${
          required && !value ? 'date-picker-required' : ''
        }`}
        onClick={() => {
          if (!open) {
            setView(
              makeDate(
                selected.getUTCFullYear(),
                selected.getUTCMonth() + 1,
                1
              )
            );
          }

          setOpen(v => !v);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className="date-picker-icon">▦</span>

        <span className={value ? '' : 'date-picker-placeholder'}>
          {value
            ? dateText + (includeTime ? ` · ${timeText}` : '')
            : placeholder}
        </span>

        <span className="date-picker-caret">⌄</span>
      </button>

      {open && (
        <div
          className="date-picker-popover"
          role="dialog"
          aria-label={label || 'اختيار التاريخ'}
        >
          <div className="date-picker-month">
            <button
              type="button"
              aria-label="الشهر التالي"
              onClick={() =>
                setView(
                  makeDate(
                    view.getUTCFullYear(),
                    view.getUTCMonth() + 2,
                    1
                  )
                )
              }
            >
              ‹
            </button>

            <strong>
              {monthNames[view.getUTCMonth()]} {view.getUTCFullYear()}
            </strong>

            <button
              type="button"
              aria-label="الشهر السابق"
              onClick={() =>
                setView(
                  makeDate(
                    view.getUTCFullYear(),
                    view.getUTCMonth(),
                    1
                  )
                )
              }
            >
              ›
            </button>
          </div>

          <div className="date-picker-grid">
            {week.map((d, i) => (
              <span className="date-picker-weekday" key={i}>
                {d}
              </span>
            ))}

            {cells.map((day, i) =>
              day === null ? (
                <span key={`blank-${i}`} />
              ) : (
                <button
                  type="button"
                  key={day}
                  className={`date-picker-day ${
                    selected.getUTCFullYear() === view.getUTCFullYear() &&
                    selected.getUTCMonth() === view.getUTCMonth() &&
                    selected.getUTCDate() === day &&
                    value
                      ? 'active'
                      : ''
                  } ${
                    today.getUTCFullYear() === view.getUTCFullYear() &&
                    today.getUTCMonth() === view.getUTCMonth() &&
                    today.getUTCDate() === day
                      ? 'today'
                      : ''
                  }`}
                  onClick={() => {
                    const date = makeDate(
                      view.getUTCFullYear(),
                      view.getUTCMonth() + 1,
                      day
                    );

                    commit(date);

                    if (!includeTime) {
                      setOpen(false);
                    }
                  }}
                >
                  {day}
                </button>
              )
            )}
          </div>

          {includeTime && (
            <div className="date-picker-time">
              <label>الوقت بتوقيت القاهرة</label>

              <input
                type="time"
                value={timeText}
                onChange={e =>
                  commit(
                    makeDate(
                      selected.getUTCFullYear(),
                      selected.getUTCMonth() + 1,
                      selected.getUTCDate()
                    ),
                    e.target.value
                  )
                }
              />

              <button
                type="button"
                onClick={() => setOpen(false)}
              >
                تم
              </button>
            </div>
          )}

          <div className="date-picker-footer">
            <button
              type="button"
              onClick={() => {
                const now = cairoNow();

                commit(now);

                setView(
                  makeDate(
                    now.getUTCFullYear(),
                    now.getUTCMonth() + 1,
                    1
                  )
                );
              }}
            >
              اليوم
            </button>

            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              مسح
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
