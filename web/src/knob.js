/**
 * ArcKnob — Reusable SVG arc knob control.
 * Renders an inline SVG with a 270° sweep arc, pointer drag interaction,
 * label and value display.
 */

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = (angleDeg - 90) * Math.PI / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? 0 : 1;
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

const ARC_START = 135;
const ARC_END = 405;
const ARC_SWEEP = ARC_END - ARC_START; // 270°
const CX = 32;
const CY = 32;
const R = 24;

export class ArcKnob {
  constructor({ label, min = 0, max = 127, value = 0, color = '#e94560', onChange, formatValue }) {
    this._label = label;
    this._min = min;
    this._max = max;
    this._value = Math.max(min, Math.min(max, value));
    this._color = color;
    this._onChange = onChange || null;
    this._formatValue = formatValue || ((v) => String(v));
    this._container = null;
    this._valueArc = null;
    this._pointer = null;
    this._display = null;
    this._dragging = false;
    this._dragStartY = 0;
    this._dragStartValue = 0;
  }

  get value() {
    return this._value;
  }

  /** Update visual only — no onChange fired. For external sources (MIDI CC, Opus). */
  setValue(v) {
    this._value = Math.max(this._min, Math.min(this._max, v));
    this._updateVisual();
  }

  render() {
    this._container = document.createElement('div');
    this._container.className = 'knob-container';

    // Label
    const labelEl = document.createElement('span');
    labelEl.className = 'knob-label';
    labelEl.textContent = this._label;

    // SVG
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '64');
    svg.setAttribute('height', '64');
    svg.setAttribute('viewBox', '0 0 64 64');

    // Background track
    const bgArc = document.createElementNS(ns, 'path');
    bgArc.setAttribute('d', describeArc(CX, CY, R, ARC_START, ARC_END));
    bgArc.setAttribute('fill', 'none');
    bgArc.setAttribute('stroke', '#333');
    bgArc.setAttribute('stroke-width', '4');
    bgArc.setAttribute('stroke-linecap', 'round');

    // Value arc
    this._valueArc = document.createElementNS(ns, 'path');
    this._valueArc.setAttribute('fill', 'none');
    this._valueArc.setAttribute('stroke', this._color);
    this._valueArc.setAttribute('stroke-width', '4');
    this._valueArc.setAttribute('stroke-linecap', 'round');

    // Pointer dot
    this._pointer = document.createElementNS(ns, 'circle');
    this._pointer.setAttribute('r', '3');
    this._pointer.setAttribute('fill', this._color);

    svg.appendChild(bgArc);
    svg.appendChild(this._valueArc);
    svg.appendChild(this._pointer);

    // Value display
    this._display = document.createElement('span');
    this._display.className = 'knob-display';

    this._container.appendChild(labelEl);
    this._container.appendChild(svg);
    this._container.appendChild(this._display);

    this._updateVisual();
    this._attachDrag(svg);

    return this._container;
  }

  _fraction() {
    if (this._max === this._min) return 0;
    return (this._value - this._min) / (this._max - this._min);
  }

  _updateVisual() {
    const frac = this._fraction();
    const angle = ARC_START + frac * ARC_SWEEP;

    // Value arc (avoid zero-length path)
    if (frac > 0.005) {
      this._valueArc.setAttribute('d', describeArc(CX, CY, R, ARC_START, angle));
      this._valueArc.style.display = '';
    } else {
      this._valueArc.style.display = 'none';
    }

    // Pointer position
    const pos = polarToCartesian(CX, CY, R, angle);
    this._pointer.setAttribute('cx', pos.x);
    this._pointer.setAttribute('cy', pos.y);

    // Display
    this._display.textContent = this._formatValue(this._value);
  }

  _attachDrag(svg) {
    const onPointerDown = (e) => {
      e.preventDefault();
      this._dragging = true;
      this._dragStartY = e.clientY;
      this._dragStartValue = this._value;
      svg.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e) => {
      if (!this._dragging) return;
      const dy = this._dragStartY - e.clientY; // up = positive
      const range = this._max - this._min;
      const delta = Math.round(dy / 200 * range);
      const newVal = Math.max(this._min, Math.min(this._max, this._dragStartValue + delta));
      if (newVal !== this._value) {
        this._value = newVal;
        this._updateVisual();
        if (this._onChange) this._onChange(this._value);
      }
    };

    const onPointerUp = () => {
      this._dragging = false;
    };

    svg.addEventListener('pointerdown', onPointerDown);
    svg.addEventListener('pointermove', onPointerMove);
    svg.addEventListener('pointerup', onPointerUp);
    svg.addEventListener('pointercancel', onPointerUp);
  }
}
