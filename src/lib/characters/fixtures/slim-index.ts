import type { SlimIndex } from '../types';

/**
 * Twelve fake parts for tests: enough to cover every rule of the validator
 * (slots, one-pieces, conflicts by id and by tag, options, patterns, a tattoo).
 * Tri counts are small round numbers on purpose.
 */
export const FIXTURE_INDEX: SlimIndex = {
  version: 1,
  baseTris: { seated: 600, stand: 600 },
  aliases: { 'old-crop': 'short-crop' },
  parts: {
    'short-crop': {
      id: 'short-crop',
      name: 'Short crop',
      category: 'hair',
      slots: ['hair'],
      tags: ['short'],
      hides: [],
      channels: { main: { default: '#2a2220', family: 'hair' } },
      tris: { seated: 300, stand: 300 }
    },
    'swept-back-bun': {
      id: 'swept-back-bun',
      name: 'Swept back with bun',
      category: 'hair',
      slots: ['hair'],
      tags: ['bun', 'long'],
      channels: {
        main: { default: '#4d3427', family: 'hair' },
        accent: { default: '#6b4a36', family: 'hair' }
      },
      tris: { seated: 450, stand: 450 }
    },
    'short-full': {
      id: 'short-full',
      name: 'Short full beard',
      category: 'beard',
      slots: ['beard'],
      channels: { main: { default: '#2a2220', family: 'hair' } },
      options: { length: ['short', 'medium', 'long'] },
      tris: { seated: 200, stand: 200 }
    },
    'top-hat': {
      id: 'top-hat',
      name: 'Top hat',
      category: 'hat',
      slots: ['hat'],
      tags: ['tall-hat'],
      hides: ['hair-crown'],
      conflicts: ['tag:bun'],
      channels: { main: { default: '#1c1c1e', family: 'cloth' } },
      tris: { seated: 150, stand: 150 }
    },
    'round-gold': {
      id: 'round-gold',
      name: 'Round gold glasses',
      category: 'eyewear',
      slots: ['eyewear'],
      hides: ['brows'],
      channels: { frame: { default: '#c9a227', family: 'frame' } },
      tris: { seated: 200, stand: 200 }
    },
    stud: {
      id: 'stud',
      name: 'Stud earring',
      category: 'earring',
      slots: ['ear-l', 'ear-r'],
      channels: { main: { default: '#c0c0c0', family: 'frame' } },
      tris: { seated: 24, stand: 24 }
    },
    'tee-crew': {
      id: 'tee-crew',
      name: 'Crew-neck tee',
      category: 'top',
      slots: ['top'],
      channels: { main: { default: '#dedfd8', family: 'cloth' } },
      patterns: ['plain', 'stripes-h'],
      tris: { seated: 600, stand: 650 }
    },
    'track-jacket': {
      id: 'track-jacket',
      name: 'Track jacket',
      category: 'outer',
      slots: ['outer'],
      channels: {
        main: { default: '#dedfd8', family: 'cloth' },
        accent: { default: '#7a9395', family: 'cloth' }
      },
      patterns: ['colourblock'],
      tris: { seated: 550, stand: 580 }
    },
    'jeans-straight': {
      id: 'jeans-straight',
      name: 'Straight jeans',
      category: 'bottom',
      slots: ['bottom'],
      channels: { main: { default: '#3a5a45', family: 'cloth' } },
      tris: { seated: 280, stand: 300 }
    },
    'dress-short': {
      id: 'dress-short',
      name: 'Short dress',
      category: 'bottom',
      slots: ['bottom'],
      occupies: ['top'],
      channels: { main: { default: '#7a3b4a', family: 'cloth' } },
      patterns: ['plain', 'dots'],
      tris: { seated: 700, stand: 720 }
    },
    'sneakers-low': {
      id: 'sneakers-low',
      name: 'Low sneakers',
      category: 'shoes',
      slots: ['shoes'],
      channels: {
        main: { default: '#e3e3db', family: 'cloth' },
        sole: { default: '#b0b1a9', family: 'cloth' }
      },
      tris: { seated: 180, stand: 190 }
    },
    'forearm-ink': {
      id: 'forearm-ink',
      name: 'Forearm ink',
      category: 'tattoo',
      slots: [],
      channels: { main: { default: '#2b2f4a', family: 'skin' } },
      tris: { seated: 0, stand: 0 }
    },
    'old-parka': {
      id: 'old-parka',
      name: 'Old parka (deprecated)',
      category: 'outer',
      slots: ['outer'],
      channels: { main: { default: '#556b2f', family: 'cloth' } },
      deprecated: true,
      tris: { seated: 520, stand: 520 }
    }
  }
};
