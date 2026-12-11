import type {
  Artifact,
  MosaicLayoutPreset,
} from "@/lib/schemas/timeline.schema";

/**
 * Tọa độ lưới khảm 6 cột: [colStart, colSpan, rowStart, rowSpan].
 * Ô đầu tiên (index 0) luôn là ô Hero trung tâm.
 */
export type MosaicSlot = readonly [number, number, number, number];

export const MOSAIC_LAYOUTS: Record<MosaicLayoutPreset, MosaicSlot[]> = {
  clusterA: [
    [2, 2, 1, 2], // Hero trung tâm trên
    [4, 2, 1, 1], // Ngang phải trên
    [1, 1, 2, 2], // Dọc trái nhô ra
    [4, 1, 2, 2], // Dọc giữa phải
    [5, 2, 2, 1], // Ngang phải giữa nhô ra
    [2, 2, 3, 2], // Khối lớn dưới trái
    [5, 1, 3, 1], // Ô nhỏ chấm phá dưới phải
  ],
  clusterB: [
    [1, 2, 1, 2], // Hero trái trên
    [3, 2, 1, 1], // Ngang đỉnh giữa
    [3, 1, 2, 2], // Dọc trung tâm
    [4, 2, 2, 2], // Hero phải giữa
    [6, 1, 2, 1], // Ô nhỏ nhô sang phải
    [2, 1, 3, 2], // Chân dọc trái dưới
    [3, 2, 4, 1], // Ngang đáy
  ],
  clusterC: [
    [3, 2, 1, 2], // Hero đỉnh giữa
    [1, 2, 2, 1], // Ngang trái nhô ra
    [5, 1, 1, 2], // Dọc mảnh phải trên
    [2, 1, 3, 2], // Dọc trái dưới
    [3, 2, 3, 2], // Hero đáy giữa
    [5, 2, 3, 1], // Ngang phải dưới nhô ra
    [6, 1, 2, 1], // Ô nhỏ phải giữa
  ],
};

const COMPACT_LAYOUTS_4: Record<MosaicLayoutPreset, MosaicSlot[]> = {
  clusterA: [
    [2, 2, 1, 2],
    [4, 2, 1, 1],
    [4, 2, 2, 1],
    [1, 3, 3, 1],
  ],
  clusterB: [
    [1, 2, 1, 2],
    [3, 2, 1, 1],
    [3, 3, 2, 1],
    [2, 3, 3, 1],
  ],
  clusterC: [
    [3, 2, 1, 2],
    [1, 2, 2, 1],
    [5, 1, 1, 2],
    [2, 3, 3, 1],
  ],
};

const COMPACT_LAYOUTS_5: Record<MosaicLayoutPreset, MosaicSlot[]> = {
  clusterA: [
    [2, 2, 1, 2],
    [4, 2, 1, 1],
    [1, 1, 2, 2],
    [4, 2, 2, 1],
    [2, 3, 3, 1],
  ],
  clusterB: [
    [1, 2, 1, 2],
    [3, 2, 1, 1],
    [3, 1, 2, 2],
    [4, 2, 2, 2],
    [1, 2, 3, 1],
  ],
  clusterC: [
    [3, 2, 1, 2],
    [1, 2, 2, 1],
    [5, 1, 1, 2],
    [2, 1, 3, 2],
    [3, 3, 3, 1],
  ],
};

function selectBaseSlots(
  totalCount: number,
  preset: MosaicLayoutPreset,
): MosaicSlot[] {
  if (totalCount === 1) return [[2, 4, 1, 3]];
  if (totalCount === 2) {
    return [
      [1, 3, 1, 3],
      [4, 3, 1, 3],
    ];
  }
  if (totalCount === 3) {
    return [
      [2, 3, 1, 2],
      [5, 2, 1, 2],
      [1, 3, 3, 1],
    ];
  }
  if (totalCount === 4) {
    return COMPACT_LAYOUTS_4[preset] ?? COMPACT_LAYOUTS_4.clusterA;
  }
  if (totalCount === 5) {
    return COMPACT_LAYOUTS_5[preset] ?? COMPACT_LAYOUTS_5.clusterA;
  }

  const base = MOSAIC_LAYOUTS[preset] ?? MOSAIC_LAYOUTS.clusterA;
  if (totalCount <= base.length) {
    return base.slice(0, totalCount);
  }

  const slots: MosaicSlot[] = [...base];
  const overflowCount = totalCount - base.length;

  // Mở rộng theo nhịp khảm bất đối xứng từ hàng 5 trở xuống cho 8–12+ ảnh
  if (overflowCount === 1) {
    slots.push([2, 3, 5, 1]);
  } else if (overflowCount === 2) {
    slots.push([1, 2, 5, 1], [4, 2, 5, 1]);
  } else {
    let idx = 0;
    let rowBase = 5;
    while (idx < overflowCount) {
      const bandSlots: MosaicSlot[] = [
        [1, 2, rowBase, 2],
        [3, 2, rowBase, 1],
        [5, 2, rowBase, 2],
        [3, 2, rowBase + 1, 1],
      ];
      for (const s of bandSlots) {
        if (idx >= overflowCount) break;
        slots.push(s);
        idx += 1;
      }
      rowBase += 2;
    }
  }

  return slots;
}

function getSlotOrientationScore(
  slot: MosaicSlot,
  aspectRatio: number,
): number {
  const [, colSpan, , rowSpan] = slot;
  const slotRatio = (colSpan * 1.2) / rowSpan;
  return Math.abs(Math.log(Math.max(0.2, aspectRatio) / slotRatio));
}

export interface PlacedArtifactTile {
  artifact: Artifact;
  originalIndex: number;
  slot: MosaicSlot;
  isHero: boolean;
}

/**
 * Tự động chọn Artifact có media.visualWeight cao nhất đưa vào ô Hero trung tâm,
 * đồng thời chọn layout thích ứng từ 1..12+ ảnh và ghép các ô còn lại theo tỉ lệ khung hình.
 */
export function assignArtifactsToMosaic(
  artifacts: Artifact[],
  preset: MosaicLayoutPreset = "clusterA",
): PlacedArtifactTile[] {
  if (artifacts.length === 0) return [];

  let heroIdx = 0;
  let maxWeight = artifacts[0].media.visualWeight;

  for (let i = 1; i < artifacts.length; i++) {
    if (artifacts[i].media.visualWeight > maxWeight) {
      maxWeight = artifacts[i].media.visualWeight;
      heroIdx = i;
    }
  }

  const slots = selectBaseSlots(artifacts.length, preset);
  const heroSlot = slots[0];
  const remainingSlots = slots.slice(1);

  const rest = artifacts
    .map((artifact, idx) => ({ artifact, originalIndex: idx }))
    .filter((item) => item.originalIndex !== heroIdx);

  const availableSlotIndices = remainingSlots.map((_, idx) => idx);
  const placedRest: PlacedArtifactTile[] = [];

  for (const item of rest) {
    let bestPoolPos = 0;
    let bestScore = Infinity;

    for (let pos = 0; pos < availableSlotIndices.length; pos++) {
      const slotIdx = availableSlotIndices[pos];
      const score = getSlotOrientationScore(
        remainingSlots[slotIdx],
        item.artifact.media.aspectRatio,
      );
      if (score < bestScore) {
        bestScore = score;
        bestPoolPos = pos;
      }
    }

    const chosenSlotIdx = availableSlotIndices.splice(bestPoolPos, 1)[0];
    placedRest.push({
      artifact: item.artifact,
      originalIndex: item.originalIndex,
      slot: remainingSlots[chosenSlotIdx],
      isHero: false,
    });
  }

  return [
    {
      artifact: artifacts[heroIdx],
      originalIndex: heroIdx,
      slot: heroSlot,
      isHero: true,
    },
    ...placedRest,
  ];
}
