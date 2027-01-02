'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Award,
  BarChart3,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Database,
  Download,
  Edit2,
  ListFilter,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Shield,
  Shuffle,
  Sparkles,
  Sun,
  Trash2,
  Trophy,
  Undo2,
  Unlock,
  Upload,
  UserPlus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';

const STORAGE_KEY = 'amateur_baseball_db_v3';
const ADMIN_PW_STORAGE_KEY = 'statlog_admin_pw_v1';
const AI_STATE_STORAGE_KEY = 'statlog_ai_balance_v1';
const REGULATION_INNINGS = 5;
const MAX_EXTRA_INNINGS = 7;
const APP_VERSION = 'v1.0.0';
const QUALIFIED_MIN_PA = 10;
const QUALIFIED_MIN_PITCHING_OUTS = 9; // 3.0 IP

const VALID_POSITIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH'];
const PREFERRED_DEFENSE_POSITIONS = [
  { code: 'P', label: '선발(P)' },
  { code: 'C', label: '포수(C)' },
  { code: '1B', label: '1루(1B)' },
  { code: '2B', label: '2루(2B)' },
  { code: '3B', label: '3루(3B)' },
  { code: 'SS', label: '유격(SS)' },
  { code: 'LF', label: '좌익(LF)' },
  { code: 'CF', label: '중견(CF)' },
  { code: 'RF', label: '우익(RF)' },
];
const POSITION_KO = {
  P: '투수',
  C: '포수',
  '1B': '1루수',
  '2B': '2루수',
  '3B': '3루수',
  SS: '유격수',
  LF: '좌익수',
  CF: '중견수',
  RF: '우익수',
  DH: '지명타자',
};

const POSITION_GROUPS = [
  { label: '투수', positions: ['P'] },
  { label: '포수', positions: ['C'] },
  { label: '내야', positions: ['1B', '2B', '3B', 'SS', 'DH'] },
  { label: '외야', positions: ['LF', 'CF', 'RF'] },
];

const THROWS_BATS_OPTIONS = ['우투우타', '우투좌타', '좌투좌타', '좌투우타', '우투양타'];
const TIER_OPTIONS = ['S', 'A', 'B', 'C'];
const EXCEPTION_REASONS = ['안타 후 추가 득점', '야수선택', '기타'];

const PRESET_AVATARS = [
  { id: 'emerald', label: '에메랄드 에이스', bg: 'linear-gradient(135deg, #10b981, #065f46)', emoji: '⚾' },
  { id: 'amber', label: '골든 슬러거', bg: 'linear-gradient(135deg, #f59e0b, #92400e)', emoji: '🏏' },
  { id: 'sky', label: '스카이 파이어볼러', bg: 'linear-gradient(135deg, #0ea5e9, #1e3a8a)', emoji: '🔥' },
  { id: 'rose', label: '크림슨 캡틴', bg: 'linear-gradient(135deg, #f43f5e, #881337)', emoji: '🧢' },
  { id: 'violet', label: '바이올렛 스타', bg: 'linear-gradient(135deg, #8b5cf6, #4c1d95)', emoji: '⚡' },
  { id: 'slate', label: '클래식 글러브', bg: 'linear-gradient(135deg, #475569, #0f172a)', emoji: '🧤' },
];

// ============================================================================
// RE24 (Expected Runs Matrix) Inherited Runner Adjusted Runs Module
// ============================================================================
const RE24_MATRIX = {
  // 0 Outs
  '0_000': 0.481, '0_100': 0.859, '0_010': 1.100, '0_001': 1.350,
  '0_110': 1.437, '0_101': 1.784, '0_011': 1.964, '0_111': 2.292,
  // 1 Out
  '1_000': 0.254, '1_100': 0.509, '1_010': 0.664, '1_001': 0.950,
  '1_110': 0.884, '1_101': 1.130, '1_011': 1.376, '1_111': 1.541,
  // 2 Outs
  '2_000': 0.098, '2_100': 0.224, '2_010': 0.319, '2_001': 0.353,
  '2_110': 0.429, '2_101': 0.478, '2_011': 0.580, '2_111': 0.736,
};

function getRE24(outs, bases) {
  // Edge Case 4: At 3 outs (inning end), residual RE is strictly 0.00
  if ((outs || 0) >= 3) return 0.0;
  const clampedOuts = Math.max(0, Math.min(2, outs || 0));
  const b1 = bases?.first ? '1' : '0';
  const b2 = bases?.second ? '1' : '0';
  const b3 = bases?.third ? '1' : '0';
  return RE24_MATRIX[`${clampedOuts}_${b1}${b2}${b3}`] ?? 0.0;
}

class RE24InheritedRunnerEngine {
  constructor() {
    this.pitcherStats = {};
    this.currentStint = null;
  }

  _ensurePitcher(pitcherId, pitcherName) {
    if (!this.pitcherStats[pitcherId]) {
      this.pitcherStats[pitcherId] = {
        pitcherId,
        pitcherName: pitcherName || pitcherId,
        directRunsAllowed: 0,
        adjustedRA: 0,
        inheritedRunners: 0, // IR
        inheritedScored: 0,  // IS
        irsPercent: 0,       // IS / IR * 100
        stints: [],
      };
    }
    return this.pitcherStats[pitcherId];
  }

  startInning(pitcherId, pitcherName) {
    const p = this._ensurePitcher(pitcherId, pitcherName);
    this.currentStint = {
      pitcherId,
      pitcherName: p.pitcherName,
      isStarterForInning: true,
      reIn: 0.0, // Inning starter inherits 0 runners
      reOut: 0.0,
      runsDuringStint: 0,
    };
  }

  // Edge Cases 1, 2, 3: Snapshot RE(S_in) immediately before first pitch, chain A -> B -> C, track responsiblePitcherId
  changePitcher({ newPitcherId, newPitcherName, outs, bases }) {
    const reAtSwitch = getRE24(outs, bases);
    if (this.currentStint) {
      const prevStat = this._ensurePitcher(this.currentStint.pitcherId, this.currentStint.pitcherName);
      this.currentStint.reOut = reAtSwitch;
      // Conservation formula: RA = runsDuringStint + RE(S_out) - RE(S_in)
      // Starter A (reIn=0): R_A + RE(S_in_B)
      // Middle B (A->B->C): R_B + RE(S_in_C) - RE(S_in_B)
      const stintRA = this.currentStint.runsDuringStint + this.currentStint.reOut - this.currentStint.reIn;
      prevStat.directRunsAllowed += this.currentStint.runsDuringStint;
      prevStat.adjustedRA += stintRA;
      prevStat.stints.push({ ...this.currentStint, stintRA });
    }

    const nextStat = this._ensurePitcher(newPitcherId, newPitcherName);
    const runnersOnBase = [bases?.first, bases?.second, bases?.third].filter(Boolean);
    const irCount = runnersOnBase.filter((r) => r.responsiblePitcherId !== newPitcherId).length;
    nextStat.inheritedRunners += irCount;
    nextStat.irsPercent =
      nextStat.inheritedRunners > 0
        ? Number(((nextStat.inheritedScored / nextStat.inheritedRunners) * 100).toFixed(1))
        : 0;

    this.currentStint = {
      pitcherId: newPitcherId,
      pitcherName: nextStat.pitcherName,
      isStarterForInning: false,
      reIn: reAtSwitch,
      reOut: 0.0,
      runsDuringStint: 0,
    };

    return { reAtSwitch, irCount };
  }

  recordRunScored({ runnerResponsiblePitcherId, activePitcherId, activePitcherName }) {
    if (!this.currentStint && activePitcherId) {
      this.startInning(activePitcherId, activePitcherName);
    }
    if (!this.currentStint) return;
    this.currentStint.runsDuringStint += 1;

    const activeStat = this._ensurePitcher(this.currentStint.pitcherId, this.currentStint.pitcherName);
    if (runnerResponsiblePitcherId && runnerResponsiblePitcherId !== this.currentStint.pitcherId) {
      activeStat.inheritedScored += 1;
      activeStat.irsPercent =
        activeStat.inheritedRunners > 0
          ? Number(((activeStat.inheritedScored / activeStat.inheritedRunners) * 100).toFixed(1))
          : 0;
    }
  }

  // Edge Case 4: Inning end (3 outs) strictly sets RE(S_end) = 0.00
  endInning() {
    if (!this.currentStint) return;
    const stat = this._ensurePitcher(this.currentStint.pitcherId, this.currentStint.pitcherName);
    this.currentStint.reOut = 0.0;
    const stintRA = this.currentStint.runsDuringStint + 0.0 - this.currentStint.reIn;
    stat.directRunsAllowed += this.currentStint.runsDuringStint;
    stat.adjustedRA += stintRA;
    stat.stints.push({ ...this.currentStint, stintRA });
    this.currentStint = null;
  }

  evaluateEvents(events) {
    (events || []).forEach((ev) => {
      if (ev.type === 'INNING_START') {
        this.startInning(ev.pitcherId, ev.pitcherName);
      } else if (ev.type === 'PITCHING_CHANGE') {
        this.changePitcher(ev);
      } else if (ev.type === 'RUN_SCORED') {
        this.recordRunScored(ev);
      } else if (ev.type === 'INNING_END') {
        this.endInning();
      }
    });
    return this.getSummary();
  }

  getSummary() {
    const list = Object.values(this.pitcherStats).map((p) => {
      const liveStint = this.currentStint && this.currentStint.pitcherId === p.pitcherId ? this.currentStint : null;
      const totalDirect = p.directRunsAllowed + (liveStint ? liveStint.runsDuringStint : 0);
      const liveAdj = liveStint ? liveStint.runsDuringStint - liveStint.reIn : 0;
      const totalAdj = Number((p.adjustedRA + liveAdj).toFixed(3));
      const irsPercent =
        p.inheritedRunners > 0
          ? Number(((p.inheritedScored / p.inheritedRunners) * 100).toFixed(1))
          : 0;
      return {
        ...p,
        directRunsAllowed: totalDirect,
        adjustedRA: totalAdj,
        irsPercent,
      };
    });
    const totalActualRuns = list.reduce((s, p) => s + p.directRunsAllowed, 0);
    const totalAdjustedRA = Number(list.reduce((s, p) => s + p.adjustedRA, 0).toFixed(3));
    return { pitchers: list, totalActualRuns, totalAdjustedRA };
  }
}

function runSampleMultiChangeRE24Test() {
  // 1이닝 동안 투수가 2번 교체되는(A -> B -> C) 가상 Play-by-Play 검증 샘플
  const sampleEvents = [
    { type: 'INNING_START', pitcherId: 'P_A', pitcherName: '투수 A (선발)' },
    // 투수 A: 무사 만루 위기에서 1실점 후, 1사 1·2루 상황에서 투수 B로 교체 (RE(1_110) = 0.884)
    { type: 'RUN_SCORED', runnerResponsiblePitcherId: 'P_A', activePitcherId: 'P_A', activePitcherName: '투수 A (선발)' },
    {
      type: 'PITCHING_CHANGE',
      newPitcherId: 'P_B',
      newPitcherName: '투수 B (중간계투)',
      outs: 1,
      bases: {
        first: { playerId: 'R1', responsiblePitcherId: 'P_A' },
        second: { playerId: 'R2', responsiblePitcherId: 'P_A' },
        third: null,
      },
    },
    // 투수 B: A의 승계주자 R2 실점(1점) + 본인 주자 1명 출루 후 2사 1·3루에서 투수 C로 교체 (RE(2_101) = 0.478)
    { type: 'RUN_SCORED', runnerResponsiblePitcherId: 'P_A', activePitcherId: 'P_B', activePitcherName: '투수 B (중간계투)' },
    {
      type: 'PITCHING_CHANGE',
      newPitcherId: 'P_C',
      newPitcherName: '투수 C (마무리)',
      outs: 2,
      bases: {
        first: { playerId: 'R3', responsiblePitcherId: 'P_B' },
        second: null,
        third: { playerId: 'R1', responsiblePitcherId: 'P_A' },
      },
    },
    // 투수 C: 2사 1·3루에서 무실점으로 3아웃 이닝 종료 (RE(S_end) = 0.000)
    { type: 'INNING_END' },
  ];

  const engine = new RE24InheritedRunnerEngine();
  const summary = engine.evaluateEvents(sampleEvents);
  const conservationPass = Math.abs(summary.totalActualRuns - summary.totalAdjustedRA) < 0.001;
  return {
    ...summary,
    conservationPass,
    reBIn: 0.884,
    reCIn: 0.478,
    reEnd: 0.0,
  };
}

// ============================================================================
// Official KBO/MLB Pitcher Decision Engine (Win / Loss / Hold / Save)
// ============================================================================
class PitcherDecisionEngine {
  constructor(options = {}) {
    this.scheduledInnings = options.scheduledInnings || 9;
    this.allowRule917b = options.allowRule917b ?? true;
    this.rule917bMinStarterRuns = options.rule917bMinStarterRuns ?? 5;
    this.rule917bMinRelieverOuts = options.rule917bMinRelieverOuts ?? 9; // 3.0 IP
  }

  evaluateGame({ events = [], finalAwayScore = 0, finalHomeScore = 0, scheduledInnings, isColdGame = false }) {
    const targetInnings = scheduledInnings || this.scheduledInnings;
    const baseStarterInnings = targetInnings <= 5 ? 3 : targetInnings <= 7 ? 4 : 5;
    const minStarterInnings = isColdGame ? Math.max(1, baseStarterInnings - 1) : baseStarterInnings;
    const minStarterOuts = minStarterInnings * 3; // 정규: 5이닝→3IP, 7이닝→4IP / 콜드게임(1이닝 완화): 5이닝→2IP, 7이닝→3IP

    // Edge Case 3: Tie game -> both Win & Loss are null
    if (finalAwayScore === finalHomeScore) {
      return {
        winning_pitcher_id: null,
        losing_pitcher_id: null,
        save_pitcher_id: null,
        hold_pitcher_ids: [],
        reason_log: `무승부(${finalAwayScore}:${finalHomeScore}) 종료로 승리·패전 투수 없음`,
      };
    }

    const winningTeam = finalHomeScore > finalAwayScore ? 'home' : 'away';
    const losingTeam = winningTeam === 'home' ? 'away' : 'home';

    // Track pitching appearances per team
    const appearances = { home: [], away: [] };
    const currentPitcher = { home: null, away: null };
    const scoreTimeline = [];
    let away = 0;
    let home = 0;

    const getOrPushAppearance = (team, pitcherId, pitcherName, inning, entryLead, entryRunners) => {
      const existing = appearances[team].find((a) => a.pitcherId === pitcherId);
      if (existing) return existing;
      const app = {
        pitcherId,
        pitcherName: pitcherName || pitcherId,
        isStarter: appearances[team].length === 0,
        entryInning: inning,
        entryLead,
        entryRunners: entryRunners || 0,
        exitLead: entryLead,
        outs: 0,
        runs: 0,
        hits: 0,
        so: 0,
        relinquishedLead: false,
      };
      appearances[team].push(app);
      return app;
    };

    events.forEach((ev, idx) => {
      const defTeam = ev.defendingTeam; // 'home' | 'away'
      if (ev.type === 'PITCHER_ENTER') {
        const prevId = currentPitcher[defTeam];
        if (prevId) {
          const prevApp = appearances[defTeam].find((a) => a.pitcherId === prevId);
          if (prevApp) {
            prevApp.exitLead = defTeam === 'home' ? home - away : away - home;
          }
        }
        const entryLead = defTeam === 'home' ? home - away : away - home;
        getOrPushAppearance(defTeam, ev.pitcherId, ev.pitcherName, ev.inning || 1, entryLead, ev.runnersOnBase || 0);
        currentPitcher[defTeam] = ev.pitcherId;
      } else if (ev.type === 'OUT') {
        const pid = ev.pitcherId || currentPitcher[defTeam];
        const app = appearances[defTeam].find((a) => a.pitcherId === pid);
        if (app) {
          app.outs += ev.outsCount || 1;
          if (ev.isStrikeout) app.so += 1;
        }
      } else if (ev.type === 'HIT') {
        const pid = ev.pitcherId || currentPitcher[defTeam];
        const app = appearances[defTeam].find((a) => a.pitcherId === pid);
        if (app) app.hits += 1;
      } else if (ev.type === 'RUN') {
        const scoringTeam = ev.scoringTeam; // 'home' | 'away'
        const concededTeam = scoringTeam === 'home' ? 'away' : 'home';
        const prevWinnerDiff = winningTeam === 'home' ? home - away : away - home;

        if (scoringTeam === 'home') home += 1;
        else away += 1;

        const respId = ev.responsiblePitcherId || currentPitcher[concededTeam];
        const respApp = appearances[concededTeam].find((a) => a.pitcherId === respId);
        if (respApp) respApp.runs += 1;

        const activeConcedingApp = appearances[concededTeam].find(
          (a) => a.pitcherId === currentPitcher[concededTeam]
        );
        if (concededTeam === winningTeam) {
          const newWinDiff = winningTeam === 'home' ? home - away : away - home;
          if (prevWinnerDiff > 0 && newWinDiff <= 0) {
            if (activeConcedingApp) activeConcedingApp.relinquishedLead = true;
            if (respApp) respApp.relinquishedLead = true;
          }
        }

        scoreTimeline.push({
          idx,
          inning: ev.inning || 1,
          isBottom: Boolean(ev.isBottom),
          away,
          home,
          scoringTeam,
          responsiblePitcherId: respId,
          winningTeamPitcherAtMoment: currentPitcher[winningTeam],
          isWalkOff: Boolean(ev.isWalkOff),
        });
      }
    });

    // Finalize exit leads for finishing pitchers
    ['home', 'away'].forEach((team) => {
      const lastId = currentPitcher[team];
      const lastApp = appearances[team].find((a) => a.pitcherId === lastId);
      if (lastApp) {
        lastApp.exitLead = team === 'home' ? finalHomeScore - finalAwayScore : finalAwayScore - finalHomeScore;
      }
    });

    // Find the permanent go-ahead run index (last time winner moved from <=0 lead to >0 lead)
    let decisiveRun = null;
    for (let i = 0; i < scoreTimeline.length; i++) {
      const cur = scoreTimeline[i];
      const prevDiff =
        i === 0
          ? 0
          : winningTeam === 'home'
          ? scoreTimeline[i - 1].home - scoreTimeline[i - 1].away
          : scoreTimeline[i - 1].away - scoreTimeline[i - 1].home;
      const curDiff = winningTeam === 'home' ? cur.home - cur.away : cur.away - cur.home;
      if (prevDiff <= 0 && curDiff > 0) {
        decisiveRun = cur;
      }
    }

    // ② Losing Pitcher: responsiblePitcherId of the decisive go-ahead run (Inherited Runner Rule)
    const losingPitcherId = decisiveRun?.responsiblePitcherId || appearances[losingTeam][0]?.pitcherId || null;

    // ① Winning Pitcher
    const winApps = appearances[winningTeam];
    let winningPitcherId = null;
    let reasonLog = '';

    const calcEffectiveness = (app) => app.outs * 3 + app.so * 1.5 - app.runs * 4 - app.hits * 1.5;

    if (decisiveRun?.isWalkOff) {
      // Edge Case 1: Walk-off win -> winning team's last pitcher who held top of 9th+
      const walkoffPitcher = decisiveRun.winningTeamPitcherAtMoment || winApps[winApps.length - 1]?.pitcherId || null;
      winningPitcherId = walkoffPitcher;
      reasonLog = `${decisiveRun.inning}회말 끝내기 승리: 직전 초 이닝을 막은 마지막 투수에게 구원승 부여`;
    } else if (winApps.length > 0) {
      const pitcherOfRecordId = decisiveRun?.winningTeamPitcherAtMoment || winApps[0].pitcherId;
      const pitcherOfRecord = winApps.find((a) => a.pitcherId === pitcherOfRecordId) || winApps[0];

      if (pitcherOfRecord.isStarter) {
        if (pitcherOfRecord.outs >= minStarterOuts) {
          // Edge Case 2: Rule 9.17(b) ineffective starter exception check
          const relievers = winApps.filter((a) => !a.isStarter);
          const standoutReliever = relievers.find(
            (r) => r.outs >= this.rule917bMinRelieverOuts && r.runs === 0
          );
          if (
            this.allowRule917b &&
            pitcherOfRecord.runs >= this.rule917bMinStarterRuns &&
            standoutReliever
          ) {
            winningPitcherId = standoutReliever.pitcherId;
            reasonLog = `규칙 9.17(b) 적용: 선발 대량 실점(${pitcherOfRecord.runs}실점) 후 ${formatIP(
              standoutReliever.outs
            )}이닝 무실점 호투 구원 투수에게 승리 부여`;
          } else {
            winningPitcherId = pitcherOfRecord.pitcherId;
            reasonLog = `선발 ${formatIP(pitcherOfRecord.outs)}이닝 투구(${pitcherOfRecord.runs}실점)로 ${isColdGame ? '콜드게임 ' : ''}${minStarterInnings}이닝 요건 충족 및 리드 유지`;
          }
        } else {
          // Starter < 5 innings -> Most Effective Relief Pitcher
          const relievers = winApps.filter((a) => !a.isStarter);
          if (relievers.length > 0) {
            const bestReliever = relievers.reduce((best, cur) =>
              calcEffectiveness(cur) > calcEffectiveness(best) ? cur : best
            );
            winningPitcherId = bestReliever.pitcherId;
            reasonLog = `선발 ${formatIP(pitcherOfRecord.outs)}이닝 강판으로 구원 투수 중 최고 기여도(${bestReliever.pitcherName}, 점수 ${calcEffectiveness(
              bestReliever
            ).toFixed(1)}) 판정`;
          } else {
            winningPitcherId = pitcherOfRecord.pitcherId;
            reasonLog = `단독 등판 투수 승리 판정`;
          }
        }
      } else {
        winningPitcherId = pitcherOfRecord.pitcherId;
        reasonLog = `결승점 발생 시점(리드 확보) 마운드 투수(${pitcherOfRecord.pitcherName})에게 구원승 부여`;
      }
    }

    // ③ Official KBO/MLB Save & Hold Evaluation
    let savePitcherId = null;
    const holdPitcherIds = [];
    if (winApps.length > 1) {
      const finisher = winApps[winApps.length - 1];
      if (
        finisher.pitcherId !== winningPitcherId &&
        finisher.outs >= 1 &&
        finisher.entryLead > 0 &&
        !finisher.relinquishedLead
      ) {
        const isSaveSit =
          (finisher.entryLead <= 3 && finisher.outs >= 3) ||
          finisher.entryLead <= 2 + finisher.entryRunners ||
          finisher.outs >= 9;
        if (isSaveSit) {
          savePitcherId = finisher.pitcherId;
        }
      }

      // KBO/MLB Hold: middle reliever (not starter, not finisher, not winning pitcher),
      // enters in save situation (lead <= 3 or tying run on base/at bat/on deck),
      // records at least 1 out (1/3 IP), and never relinquishes lead (including inherited runners).
      winApps.slice(1, -1).forEach((rel) => {
        const enteredInSaveSit =
          rel.entryLead > 0 && (rel.entryLead <= 3 || rel.entryLead <= 2 + rel.entryRunners);
        if (
          rel.pitcherId !== winningPitcherId &&
          enteredInSaveSit &&
          rel.outs >= 1 &&
          !rel.relinquishedLead &&
          rel.exitLead > 0
        ) {
          holdPitcherIds.push(rel.pitcherId);
        }
      });
    }

    return {
      winning_pitcher_id: winningPitcherId,
      losing_pitcher_id: losingPitcherId,
      save_pitcher_id: savePitcherId,
      hold_pitcher_ids: holdPitcherIds,
      reason_log: reasonLog,
    };
  }
}

function runPitcherDecisionUnitTests() {
  const engine = new PitcherDecisionEngine({ scheduledInnings: 9 });

  // Scenario 1: 선발 투수 6이닝 2실점 승리 (정석 케이스)
  const s1Events = [
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_SP', pitcherName: '홈 선발', inning: 1 },
    { type: 'PITCHER_ENTER', defendingTeam: 'away', pitcherId: 'A_SP', pitcherName: '원정 선발', inning: 1 },
    { type: 'RUN', scoringTeam: 'home', responsiblePitcherId: 'A_SP', inning: 2, isBottom: true },
    { type: 'RUN', scoringTeam: 'home', responsiblePitcherId: 'A_SP', inning: 2, isBottom: true },
    { type: 'RUN', scoringTeam: 'home', responsiblePitcherId: 'A_SP', inning: 4, isBottom: true },
    { type: 'RUN', scoringTeam: 'away', responsiblePitcherId: 'H_SP', inning: 5, isBottom: false },
    { type: 'RUN', scoringTeam: 'away', responsiblePitcherId: 'H_SP', inning: 5, isBottom: false },
    { type: 'OUT', defendingTeam: 'home', pitcherId: 'H_SP', outsCount: 18 }, // 6.0 IP
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_CL', pitcherName: '홈 마무리', inning: 7 },
    { type: 'OUT', defendingTeam: 'home', pitcherId: 'H_CL', outsCount: 9 }, // 3.0 IP Save
  ];
  const r1 = engine.evaluateGame({ events: s1Events, finalAwayScore: 2, finalHomeScore: 3 });

  // Scenario 2: 선발 투수 4이닝 리드 강판 후 불펜 3명이 이어 던져 승리 (구원승 판정 케이스)
  const s2Events = [
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_SP', pitcherName: '홈 선발', inning: 1 },
    { type: 'PITCHER_ENTER', defendingTeam: 'away', pitcherId: 'A_SP', pitcherName: '원정 선발', inning: 1 },
    { type: 'RUN', scoringTeam: 'home', responsiblePitcherId: 'A_SP', inning: 1, isBottom: true },
    { type: 'RUN', scoringTeam: 'home', responsiblePitcherId: 'A_SP', inning: 3, isBottom: true },
    { type: 'OUT', defendingTeam: 'home', pitcherId: 'H_SP', outsCount: 12 }, // 4.0 IP (< 5 IP)
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_RP1', pitcherName: '불펜1', inning: 5 },
    { type: 'OUT', defendingTeam: 'home', pitcherId: 'H_RP1', outsCount: 3 }, // 1.0 IP
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_RP2', pitcherName: '불펜2(핵심)', inning: 6 },
    { type: 'OUT', defendingTeam: 'home', pitcherId: 'H_RP2', outsCount: 6, isStrikeout: true }, // 2.0 IP, best score
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_RP3', pitcherName: '불펜3(마무리)', inning: 8 },
    { type: 'OUT', defendingTeam: 'home', pitcherId: 'H_RP3', outsCount: 6 }, // 2.0 IP Save
  ];
  const r2 = engine.evaluateGame({ events: s2Events, finalAwayScore: 0, finalHomeScore: 2 });

  // Scenario 3: 8회초 승계 주자 득점으로 역전패 (앞 투수 패전 판정 케이스)
  const s3Events = [
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_SP', pitcherName: '홈 선발', inning: 1 },
    { type: 'PITCHER_ENTER', defendingTeam: 'away', pitcherId: 'A_SP', pitcherName: '원정 선발', inning: 1 },
    { type: 'RUN', scoringTeam: 'home', responsiblePitcherId: 'A_SP', inning: 3, isBottom: true },
    { type: 'OUT', defendingTeam: 'home', pitcherId: 'H_SP', outsCount: 21 }, // 7.0 IP
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_RP1', pitcherName: '홈 셋업(주자출루)', inning: 8 },
    // H_RP1 puts runners on base, replaced by H_RP2
    { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: 'H_RP2', pitcherName: '홈 구원2', inning: 8, runnersOnBase: 2 },
    { type: 'PITCHER_ENTER', defendingTeam: 'away', pitcherId: 'A_RP1', pitcherName: '원정 구원', inning: 7 },
    // 8회초 승계 주자 2명 득점 -> 원정팀 2:1 역전 (책임 투수: H_RP1)
    { type: 'RUN', scoringTeam: 'away', responsiblePitcherId: 'H_RP1', inning: 8, isBottom: false },
    { type: 'RUN', scoringTeam: 'away', responsiblePitcherId: 'H_RP1', inning: 8, isBottom: false },
    { type: 'OUT', defendingTeam: 'home', pitcherId: 'H_RP2', outsCount: 3 },
  ];
  const r3 = engine.evaluateGame({ events: s3Events, finalAwayScore: 2, finalHomeScore: 1 });

  return [
    {
      id: 'test_1',
      title: '1. 선발 6이닝 2실점 승리 (정석)',
      pass: r1.winning_pitcher_id === 'H_SP' && r1.losing_pitcher_id === 'A_SP' && r1.save_pitcher_id === 'H_CL',
      result: r1,
    },
    {
      id: 'test_2',
      title: '2. 선발 4이닝 강판 + 불펜 3명 구원승',
      pass: r2.winning_pitcher_id === 'H_RP2' && r2.losing_pitcher_id === 'A_SP' && r2.save_pitcher_id === 'H_RP3',
      result: r2,
    },
    {
      id: 'test_3',
      title: '3. 8회초 승계 주자 역전패 (앞 투수 패전)',
      pass: r3.losing_pitcher_id === 'H_RP1' && r3.winning_pitcher_id === 'A_RP1',
      result: r3,
    },
  ];
}

// ============================================================================
// Completed Games Season Analytics & Ranking Engine (타율 / 홈런 / 승리 기여도)
// ============================================================================
function analyzeCompletedGamesSeasonStats(completedGames = [], players = []) {
  const statsMap = {};
  players.forEach((p) => {
    statsMap[p.id] = {
      player: p,
      gamesPlayed: 0,
      ab: 0,
      pa: 0,
      singles: 0,
      doubles: 0,
      triples: 0,
      hr: 0,
      walks: 0,
      sf: 0,
      sb: 0,
      rbi: 0,
      wins: 0,
      losses: 0,
      saves: 0,
      holds: 0,
      pitchingOuts: 0,
      earnedRuns: 0,
    };
  });

  completedGames.forEach((game) => {
    const appearedInGame = new Set();
    const logs = game.gameLogs || [];

    logs.forEach((log) => {
      if (log.type !== 'play' || !log.batterId || !statsMap[log.batterId]) return;
      const rec = statsMap[log.batterId];
      appearedInGame.add(log.batterId);
      const r = log.result;

      if (r === '1루타') {
        rec.pa += 1; rec.ab += 1; rec.singles += 1;
      } else if (r === '2루타') {
        rec.pa += 1; rec.ab += 1; rec.doubles += 1;
      } else if (r === '3루타') {
        rec.pa += 1; rec.ab += 1; rec.triples += 1;
      } else if (r === '홈런') {
        rec.pa += 1; rec.ab += 1; rec.hr += 1;
      } else if (['삼진', '땅볼 아웃', '뜬공 아웃', '직선타', '병살타', '실책 출루'].includes(r)) {
        rec.pa += 1; rec.ab += 1;
      } else if (r === '볼넷' || r === '사구') {
        rec.pa += 1; rec.walks += 1;
      } else if (r === '희생플라이') {
        rec.pa += 1; rec.sf += 1;
      } else if (r === '번트' || r === '포수 타격방해') {
        rec.pa += 1;
      } else if (r === '도루') {
        rec.sb += 1;
      }
      rec.rbi += log.rbi || 0;
      if (log.pitcherId && statsMap[log.pitcherId]) {
        const prec = statsMap[log.pitcherId];
        if (['삼진', '땅볼 아웃', '뜬공 아웃', '직선타', '희생플라이', '번트', '도루 저지', '견제사'].includes(r)) {
          prec.pitchingOuts += 1;
        } else if (r === '병살타') {
          prec.pitchingOuts += 2;
        }
        prec.earnedRuns += log.earnedRuns || 0;
      }
    });

    const dec = game.decision;
    if (dec) {
      if (dec.winning_pitcher_id && statsMap[dec.winning_pitcher_id]) {
        statsMap[dec.winning_pitcher_id].wins += 1;
        appearedInGame.add(dec.winning_pitcher_id);
      }
      if (dec.losing_pitcher_id && statsMap[dec.losing_pitcher_id]) {
        statsMap[dec.losing_pitcher_id].losses += 1;
        appearedInGame.add(dec.losing_pitcher_id);
      }
      if (dec.save_pitcher_id && statsMap[dec.save_pitcher_id]) {
        statsMap[dec.save_pitcher_id].saves += 1;
        appearedInGame.add(dec.save_pitcher_id);
      }
      (dec.hold_pitcher_ids || []).forEach((hid) => {
        if (statsMap[hid]) {
          statsMap[hid].holds += 1;
          appearedInGame.add(hid);
        }
      });
    }

    appearedInGame.forEach((pid) => {
      if (statsMap[pid]) statsMap[pid].gamesPlayed += 1;
    });
  });

  return Object.values(statsMap).map((rec) => {
    const hits = rec.singles + rec.doubles + rec.triples + rec.hr;
    const avg = rec.ab > 0 ? hits / rec.ab : 0;
    const obpDenom = rec.ab + rec.walks + rec.sf;
    const obp = obpDenom > 0 ? (hits + rec.walks) / obpDenom : 0;
    const tb = rec.singles + rec.doubles * 2 + rec.triples * 3 + rec.hr * 4;
    const slg = rec.ab > 0 ? tb / rec.ab : 0;
    const ops = obp + slg;
    // 승리 기여도 (Win Contribution / WAR)
    const winContribution = Math.max(
      0,
      Number(
        (
          rec.singles * 0.05 +
          rec.doubles * 0.09 +
          rec.triples * 0.13 +
          rec.hr * 0.22 +
          rec.walks * 0.04 +
          rec.rbi * 0.04 +
          rec.sb * 0.03 +
          rec.wins * 0.35 +
          rec.saves * 0.2 +
          rec.holds * 0.12 -
          rec.losses * 0.15
        ).toFixed(2)
      )
    );

    const era =
      rec.pitchingOuts === 0
        ? rec.earnedRuns > 0
          ? Infinity
          : 0
        : (rec.earnedRuns * 9) / (rec.pitchingOuts / 3);
    return {
      ...rec,
      hits,
      avg,
      obp,
      ops,
      era,
      ip: formatIP(rec.pitchingOuts),
      winContribution,
    };
  });
}

function createPresetDataUrl(preset) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${preset.bg.match(/#[0-9a-fA-F]{6}/g)?.[0] || '#10b981'}"/>
        <stop offset="100%" stop-color="${preset.bg.match(/#[0-9a-fA-F]{6}/g)?.[1] || '#065f46'}"/>
      </linearGradient>
    </defs>
    <rect width="160" height="160" rx="80" fill="url(#g)"/>
    <text x="80" y="96" font-size="64" text-anchor="middle">${preset.emoji}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function formatIP(pitchingOuts) {
  const outs = Math.max(0, Math.floor(pitchingOuts || 0));
  return `${Math.floor(outs / 3)}.${outs % 3}`;
}

function formatAvg(val) {
  if (!Number.isFinite(val) || val <= 0) return '.000';
  if (val >= 1) return val.toFixed(3);
  return val.toFixed(3).replace(/^0/, '');
}

function formatOps(val) {
  if (!Number.isFinite(val) || val <= 0) return '0.000';
  return val.toFixed(3);
}

function formatEra(era, pitchingOuts, earnedRuns) {
  if ((pitchingOuts || 0) === 0) {
    return (earnedRuns || 0) > 0 ? 'INF' : '0.00';
  }
  if (!Number.isFinite(era)) return 'INF';
  return era.toFixed(2);
}

function formatDec2(val) {
  if (!Number.isFinite(val) || val <= 0) return '0.00';
  return val.toFixed(2);
}

function createEmptyBatterRaw() {
  return {
    ab: 0,
    pa: 0,
    walks: 0,
    hbp: 0,
    sf: 0,
    singles: 0,
    doubles: 0,
    triples: 0,
    hr: 0,
    sb: 0,
    rbi: 0,
    runs: 0,
  };
}

function createEmptyPitcherRaw() {
  return {
    pitchingOuts: 0,
    earnedRuns: 0,
    runsAllowed: 0,
    hitsAllowed: 0,
    battersFaced: 0,
    so: 0,
    bb: 0,
    wins: 0,
    losses: 0,
    holds: 0,
    saves: 0,
    oppTotalBases: 0,
  };
}

function capturePreGameStatsSnapshot(players = []) {
  const snap = {};
  players.forEach((p) => {
    snap[p.id] = {
      batterRaw: { ...(p.batterRaw || createEmptyBatterRaw()) },
      pitcherRaw: { ...(p.pitcherRaw || createEmptyPitcherRaw()) },
      szBatterRaw: { ...(p.szBatterRaw || createEmptyBatterRaw()) },
      szPitcherRaw: { ...(p.szPitcherRaw || createEmptyPitcherRaw()) },
    };
  });
  return snap;
}

function deriveStatsFromRaw(bRaw, pRaw) {
  const b = bRaw || createEmptyBatterRaw();
  const p = pRaw || createEmptyPitcherRaw();
  const hits = (b.singles || 0) + (b.doubles || 0) + (b.triples || 0) + (b.hr || 0);
  const ab = b.ab || 0;
  const walks = b.walks || 0;
  const hbp = b.hbp || 0;
  const sf = b.sf || 0;
  const obpDenom = ab + walks + hbp + sf;
  const avg = ab > 0 ? hits / ab : 0;
  const obp = obpDenom > 0 ? (hits + walks + hbp) / obpDenom : 0;
  const totalBases = (b.singles || 0) + (b.doubles || 0) * 2 + (b.triples || 0) * 3 + (b.hr || 0) * 4;
  const slg = ab > 0 ? totalBases / ab : 0;
  const ops = obp + slg;
  const war =
    b.pa === 0 && (p.pitchingOuts || 0) === 0
      ? 0
      : Number(
          (
            ((ops - 0.65) * (b.pa || 0)) / 38 +
            (b.sb || 0) * 0.04 +
            (b.hr || 0) * 0.12
          ).toFixed(2)
        );

  const pOuts = p.pitchingOuts || 0;
  const ipNumeric = pOuts / 3;
  const era = pOuts === 0 ? ((p.earnedRuns || 0) > 0 ? Infinity : 0) : ((p.earnedRuns || 0) * 9) / ipNumeric;
  const whip = ipNumeric > 0 ? ((p.hitsAllowed || 0) + (p.bb || 0)) / ipNumeric : 0;
  const k9 = ipNumeric > 0 ? ((p.so || 0) * 9) / ipNumeric : 0;
  const bb9 = ipNumeric > 0 ? ((p.bb || 0) * 9) / ipNumeric : 0;
  const oppAb = Math.max(0, (p.battersFaced || 0) - (p.bb || 0));
  const oppObp = (p.battersFaced || 0) > 0 ? ((p.hitsAllowed || 0) + (p.bb || 0)) / p.battersFaced : 0;
  const oppSlg = oppAb > 0 ? (p.oppTotalBases || p.hitsAllowed || 0) / oppAb : 0;
  const oppOps = (p.battersFaced || 0) > 0 ? oppObp + oppSlg : 0;

  return {
    batterStats: {
      avg,
      obp,
      ops,
      hits,
      hr: b.hr || 0,
      sb: b.sb || 0,
      rbi: b.rbi || 0,
      runs: b.runs || 0,
      war: Math.max(0, war),
    },
    pitcherStats: {
      era,
      wins: p.wins || 0,
      losses: p.losses || 0,
      ip: formatIP(pOuts),
      so: p.so || 0,
      bb: p.bb || 0,
      oppOps,
      whip,
      k9,
      bb9,
      holds: p.holds || 0,
      saves: p.saves || 0,
      er: p.earnedRuns || 0,
    },
  };
}

function computeDerivedStats(player) {
  const batterRaw = player.batterRaw || createEmptyBatterRaw();
  const pitcherRaw = player.pitcherRaw || createEmptyPitcherRaw();
  const szBatterRaw = player.szBatterRaw || createEmptyBatterRaw();
  const szPitcherRaw = player.szPitcherRaw || createEmptyPitcherRaw();
  const catcherDerived = deriveStatsFromRaw(batterRaw, pitcherRaw);
  const szDerived = deriveStatsFromRaw(szBatterRaw, szPitcherRaw);

  return {
    ...player,
    batterRaw,
    pitcherRaw,
    szBatterRaw,
    szPitcherRaw,
    batterStats: catcherDerived.batterStats,
    pitcherStats: catcherDerived.pitcherStats,
    szBatterStats: szDerived.batterStats,
    szPitcherStats: szDerived.pitcherStats,
  };
}

// Automatic Tier Calculator (포수 경기 기준, 규정 타석 10타석 / 규정 이닝 3이닝 충족 시 자동 갱신)
// 100점 만점 = 투수(ERA) 60점 + 타자(OPS) 40점
// 85점 이상 S / 70점 이상 A / 40점 이상 B / 40점 미만 C
// 백분위 구간(상위 15% S / 15~40% A / 40~80% B / 하위 20% C)에 맞춰 점수 매핑
function mapPercentileToScore(pct, maxPoints) {
  const clamped = Math.max(0, Math.min(1, pct));
  if (clamped >= 0.85) {
    // Top 15% -> 85% ~ 100% of maxPoints
    return maxPoints * (0.85 + ((clamped - 0.85) / 0.15) * 0.15);
  }
  if (clamped >= 0.6) {
    // Top 15~40% -> 70% ~ 85% of maxPoints
    return maxPoints * (0.7 + ((clamped - 0.6) / 0.25) * 0.15);
  }
  if (clamped >= 0.2) {
    // Top 40~80% -> 40% ~ 70% of maxPoints
    return maxPoints * (0.4 + ((clamped - 0.2) / 0.4) * 0.3);
  }
  // Bottom 20% -> 0% ~ 40% of maxPoints
  return maxPoints * ((clamped / 0.2) * 0.4);
}

function mapOpsFallbackScore(ops) {
  // 40점 만점 (절대 기준 fallback: 규정 타자 4명 미만일 때)
  if (ops >= 1.0) return Math.min(40, 34 + ((ops - 1.0) / 0.3) * 6);
  if (ops >= 0.8) return 28 + ((ops - 0.8) / 0.2) * 6;
  if (ops >= 0.65) return 16 + ((ops - 0.65) / 0.15) * 12;
  return Math.max(0, (ops / 0.65) * 16);
}

function mapEraFallbackScore(era) {
  // 60점 만점 (절대 기준 fallback: 규정 투수 4명 미만일 때)
  if (!Number.isFinite(era)) return 0;
  if (era <= 2.5) return Math.min(60, 51 + ((2.5 - Math.max(0, era)) / 2.5) * 9);
  if (era <= 4.5) return 42 + ((4.5 - era) / 2.0) * 9;
  if (era <= 6.5) return 24 + ((6.5 - era) / 2.0) * 18;
  return Math.max(0, 24 - ((era - 6.5) / 4.0) * 24);
}

function scoreToTier(totalScore) {
  if (totalScore >= 85) return 'S';
  if (totalScore >= 70) return 'A';
  if (totalScore >= 40) return 'B';
  return 'C';
}

function applyAutoTiers(players = []) {
  // 포수 경기 기준 규정 충족 선수 풀
  const qualBatters = players.filter((p) => (p.batterRaw?.pa || 0) >= QUALIFIED_MIN_PA);
  const qualPitchers = players.filter(
    (p) => (p.pitcherRaw?.pitchingOuts || 0) >= QUALIFIED_MIN_PITCHING_OUTS
  );

  // 타자 OPS 백분위 (높을수록 상위)
  const batterScoreMap = {};
  if (qualBatters.length >= 4) {
    const sorted = [...qualBatters].sort((a, b) => (a.batterStats?.ops || 0) - (b.batterStats?.ops || 0));
    const n = sorted.length;
    sorted.forEach((p, idx) => {
      const pct = n > 1 ? idx / (n - 1) : 0.75;
      batterScoreMap[p.id] = mapPercentileToScore(pct, 40);
    });
  } else {
    qualBatters.forEach((p) => {
      batterScoreMap[p.id] = mapOpsFallbackScore(p.batterStats?.ops || 0);
    });
  }

  // 투수 ERA 백분위 (낮을수록 상위)
  const pitcherScoreMap = {};
  if (qualPitchers.length >= 4) {
    const sorted = [...qualPitchers].sort((a, b) => {
      const ea = Number.isFinite(a.pitcherStats?.era) ? a.pitcherStats.era : 999;
      const eb = Number.isFinite(b.pitcherStats?.era) ? b.pitcherStats.era : 999;
      return eb - ea; // 높은 ERA가 앞(0), 낮은 ERA가 뒤(1)
    });
    const n = sorted.length;
    sorted.forEach((p, idx) => {
      const pct = n > 1 ? idx / (n - 1) : 0.75;
      pitcherScoreMap[p.id] = mapPercentileToScore(pct, 60);
    });
  } else {
    qualPitchers.forEach((p) => {
      pitcherScoreMap[p.id] = mapEraFallbackScore(p.pitcherStats?.era ?? 99);
    });
  }

  return players.map((p) => {
    const hasB = batterScoreMap[p.id] !== undefined;
    const hasP = pitcherScoreMap[p.id] !== undefined;
    if (!hasB && !hasP) {
      return {
        ...p,
        autoTierActive: false,
        autoTierScore: null,
        autoTierBreakdown: null,
      };
    }

    let totalScore = 0;
    let pitchPts = null;
    let batPts = null;

    if (hasP && hasB) {
      pitchPts = Number(pitcherScoreMap[p.id].toFixed(1));
      batPts = Number(batterScoreMap[p.id].toFixed(1));
      totalScore = Number((pitchPts + batPts).toFixed(1));
    } else if (hasP) {
      pitchPts = Number(pitcherScoreMap[p.id].toFixed(1));
      totalScore = Number(((pitcherScoreMap[p.id] / 60) * 100).toFixed(1));
    } else {
      batPts = Number(batterScoreMap[p.id].toFixed(1));
      totalScore = Number(((batterScoreMap[p.id] / 40) * 100).toFixed(1));
    }

    const nextTier = scoreToTier(totalScore);
    return {
      ...p,
      tier: nextTier,
      autoTierActive: true,
      autoTierScore: totalScore,
      autoTierBreakdown: { pitchPts, batPts },
    };
  });
}

function makeZeroPlayer({ id, name, jerseyNumber, position, throwsBats = '우투우타', tier = 'B', team = 'our', avatarUrl = null, pitcherEligible }) {
  return computeDerivedStats({
    id,
    name,
    jerseyNumber: Number(jerseyNumber) || 0,
    position: VALID_POSITIONS.includes(position) ? position : 'DH',
    throwsBats,
    tier,
    team,
    avatarUrl,
    pitcherEligible: pitcherEligible !== undefined ? pitcherEligible : position === 'P',
    subtitle: `신규 등록 ${POSITION_KO[position] || position} | 도계 야구 미니게임`,
    isNew: true,
    batterRaw: {
      ab: 0,
      pa: 0,
      walks: 0,
      hbp: 0,
      sf: 0,
      singles: 0,
      doubles: 0,
      triples: 0,
      hr: 0,
      sb: 0,
      rbi: 0,
      runs: 0,
    },
    pitcherRaw: {
      pitchingOuts: 0,
      earnedRuns: 0,
      runsAllowed: 0,
      hitsAllowed: 0,
      battersFaced: 0,
      so: 0,
      bb: 0,
      wins: 0,
      losses: 0,
      holds: 0,
      saves: 0,
      oppTotalBases: 0,
    },
  });
}

const DEFAULT_NICKNAMES = [
  '자유', '첼시', '비둙기', '파파룡', 'KDH', '핫도그홀릭', 'Nomb', '후니', '알수없음',
  '집에가고싶다', '하지민', '구여사', '후루꾸', '안뚱83북면', '남얌', '박타니', '당근당근',
  '우창모', '문방구발코니컨설턴트', '시원맘', '테무산', '계탕', '격려하는티라미슈', '호티',
  '소답동돈주라', '김해상공', '소금쟁이', '마산아빠', '누누', '너굴맨', '데이비슨엄',
  '영수붐은온다', '으빠', 'sunny', '미래롱', '고도리당근', '최민근', '현빈', '노도바리',
  '현이', '방긋', '조선의8번타자', '중2파이어볼러', '홈런볼', '동글동글', '김ㅋㅋ',
  'LCB0604', '엔붕이', 'NC', '형준s', '가나다', '도니자', '열정적인상가이웃', '희짱',
  '김쿵', '한양대에리카', '도동빵', '창원잼민이', '캠핑하는돌고래',
  '대학생같은고등학생같은대학생', '카스84', '당근당군', '조현빈', '당근빠따', '자이하',
  '야구초보', '균필', '세캌', '삐뽀삐뽀', '애플', '최재영', '루매', '경남전자킹',
];

function comparePlayerNamesKoFirst(aName, bName) {
  const a = String(aName || '');
  const b = String(bName || '');
  const isKo = (s) => /^[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(s);
  const aKo = isKo(a);
  const bKo = isKo(b);
  if (aKo && !bKo) return -1;
  if (!aKo && bKo) return 1;
  if (aKo && bKo) return a.localeCompare(b, 'ko-KR');
  return a.localeCompare(b, 'en-US', { sensitivity: 'base' });
}

function createInitialPlayers() {
  const zeroBatterRaw = () => ({
    ab: 0,
    pa: 0,
    walks: 0,
    hbp: 0,
    sf: 0,
    singles: 0,
    doubles: 0,
    triples: 0,
    hr: 0,
    sb: 0,
    rbi: 0,
    runs: 0,
  });

  const zeroPitcherRaw = () => ({
    pitchingOuts: 0,
    earnedRuns: 0,
    runsAllowed: 0,
    hitsAllowed: 0,
    battersFaced: 0,
    so: 0,
    bb: 0,
    wins: 0,
    losses: 0,
    holds: 0,
    saves: 0,
    oppTotalBases: 0,
  });

  const cyclePositions = ['CF', 'SS', '1B', 'C', '3B', 'LF', '2B', 'RF', 'P', 'DH'];

  return [...DEFAULT_NICKNAMES].sort(comparePlayerNamesKoFirst).map((name, idx) => {
    const id = name === '루매' ? 'p_rumae' : name === '경남전자킹' ? 'p_gnking' : `p_nick_${idx + 1}`;
    const pos = name === '루매' ? 'SS' : name === '경남전자킹' ? 'P' : cyclePositions[idx % cyclePositions.length];
    const jersey = name === '루매' ? 36 : name === '경남전자킹' ? 1 : idx + 1;
    const team = 'unassigned';
    const tier = name === '루매' || name === '경남전자킹' ? 'S' : idx % 4 === 0 ? 'A' : idx % 4 === 1 ? 'B' : 'C';

    return computeDerivedStats({
      id,
      name,
      jerseyNumber: jersey,
      position: pos,
      throwsBats: idx % 4 === 0 ? '우투좌타' : idx % 5 === 0 ? '좌투좌타' : '우투우타',
      tier,
      team,
      avatarUrl: null,
      pitcherEligible: pos === 'P' || name === '루매' || name === '경남전자킹' || name === '중2파이어볼러',
      subtitle: `${POSITION_KO[pos]} | 도계 야구 미니게임`,
      isNew: false,
      batterRaw: zeroBatterRaw(),
      pitcherRaw: zeroPitcherRaw(),
    });
  });
}

function createInitialState() {
  const players = createInitialPlayers();
  const ourPlayers = players.filter((p) => p.team === 'our');
  const oppPlayers = players.filter((p) => p.team === 'opponent');
  const seedOur = ourPlayers.length > 0 ? ourPlayers : players.slice(0, 9);
  const seedOpp = oppPlayers.length > 0 ? oppPlayers : players.slice(9, 18);

  const ourLineup = Array.from({ length: 9 }, (_, i) => ({
    slotId: `our_${i + 1}`,
    playerId: seedOur[i]?.id || null,
    originalPlayerId: null,
  }));

  const opponentLineup = Array.from({ length: 9 }, (_, i) => ({
    slotId: `opp_${i + 1}`,
    playerId: seedOpp[i]?.id || null,
    originalPlayerId: null,
  }));

  const defaultOurPitcher =
    seedOur.find((p) => p.id === 'p_gnking') ||
    seedOur.find((p) => p.pitcherEligible) ||
    seedOur[0];
  const defaultOppPitcher =
    seedOpp.find((p) => p.pitcherEligible) ||
    seedOpp[seedOpp.length - 1] ||
    seedOpp[0];

  return {
    players,
    ourLineup,
    opponentLineup,
    ourDedicatedPitcherId: defaultOurPitcher?.id || '',
    oppDedicatedPitcherId: defaultOppPitcher?.id || '',
    regulationInnings: REGULATION_INNINGS,
    zoneMode: 'catcher', // 'catcher' | 'strikezone'
    preGamePlayerStats: capturePreGameStatsSnapshot(players),
    maxExtraInnings: MAX_EXTRA_INNINGS,
    gameStarted: false,
    inning: 1,
    isBottom: false,
    outs: 0,
    balls: 0,
    strikes: 0,
    bases: { first: null, second: null, third: null },
    awayScore: 0,
    homeScore: 0,
    inningScores: { away: {}, home: {} },
    teamHits: { away: 0, home: 0 },
    teamErrors: { away: 0, home: 0 },
    teamWalks: { away: 0, home: 0 },
    activePitcherId: defaultOppPitcher?.id || '',
    ourCurrentPitcherId: defaultOurPitcher?.id || '',
    oppCurrentPitcherId: defaultOppPitcher?.id || '',
    ourBatterIndex: 0,
    oppBatterIndex: 0,
    pitchCount: 0,
    pitcherPitchCounts: {},
    inningWalks: 0,
    virtualOuts: 0,
    pitcherGameRuns: {},
    gameTimeline: [],
    gameHistoryStack: [],
    completedGames: [],
    re24Events: [
      {
        type: 'INNING_START',
        pitcherId: defaultOppPitcher?.id || '',
        pitcherName: defaultOppPitcher?.name || '투수',
      },
    ],
    decisionEvents: [
      {
        type: 'PITCHER_ENTER',
        defendingTeam: 'home',
        pitcherId: defaultOppPitcher?.id || '',
        pitcherName: defaultOppPitcher?.name || '투수',
        inning: 1,
      },
      {
        type: 'PITCHER_ENTER',
        defendingTeam: 'away',
        pitcherId: defaultOurPitcher?.id || '',
        pitcherName: defaultOurPitcher?.name || '투수',
        inning: 1,
      },
    ],
    offlineMode: true,
    theme: 'dark',
    softWarnings: [],
    migratedAllUnassignedV18: true,
  };
}

function loadSavedState() {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.players)) return createInitialState();
    const regInnings = parsed.regulationInnings === 7 ? 7 : 5;
    const maxInnings = 7;
    const isUntouchedLegacy =
      !parsed.migratedAllUnassignedV18 &&
      (!parsed.gameTimeline || parsed.gameTimeline.length === 0) &&
      (!parsed.completedGames || parsed.completedGames.length === 0);
    const loadedPlayers = applyAutoTiers(
      parsed.players
        .map((p) => (isUntouchedLegacy ? { ...p, team: 'unassigned' } : p))
        .map(computeDerivedStats)
    );
    const loadedPitcherCounts =
      parsed.pitcherPitchCounts && typeof parsed.pitcherPitchCounts === 'object'
        ? parsed.pitcherPitchCounts
        : parsed.activePitcherId && parsed.pitchCount
        ? { [parsed.activePitcherId]: parsed.pitchCount }
        : {};
    return {
      ...createInitialState(),
      ...parsed,
      regulationInnings: regInnings,
      maxExtraInnings: maxInnings,
      zoneMode: parsed.zoneMode === 'strikezone' ? 'strikezone' : 'catcher',
      softWarnings: Array.isArray(parsed.softWarnings) ? parsed.softWarnings : [],
      inningScores: parsed.inningScores || { away: {}, home: {} },
      teamHits: parsed.teamHits || { away: 0, home: 0 },
      teamErrors: parsed.teamErrors || { away: 0, home: 0 },
      teamWalks: parsed.teamWalks || { away: 0, home: 0 },
      pitcherPitchCounts: loadedPitcherCounts,
      gameHistoryStack: [],
      offlineMode: true,
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      players: loadedPlayers,
      migratedAllUnassignedV18: true,
    };
  } catch {
    return createInitialState();
  }
}

export default function App() {
  const [state, setState] = useState(() => loadSavedState());
  const [activeTab, setActiveTab] = useState('record');
  const [showIntro, setShowIntro] = useState(true);
  const [introExiting, setIntroExiting] = useState(false);

  const triggerIntroAnimation = () => {
    setIntroExiting(false);
    setShowIntro(true);
  };

  useEffect(() => {
    if (!showIntro) return;
    const t1 = setTimeout(() => setIntroExiting(true), 1650);
    const t2 = setTimeout(() => {
      setShowIntro(false);
      setIntroExiting(false);
    }, 2150);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [showIntro]);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  // Modals & UI states
  const [baseActionMode, setBaseActionMode] = useState(null); // null | 'steal' | 'caught_stealing' | 'pickoff'
  const [showResetDbModal, setShowResetDbModal] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [restoreJsonText, setRestoreJsonText] = useState('');
  const [showResetGameModal, setShowResetGameModal] = useState(false);
  const [showColdGameModal, setShowColdGameModal] = useState(false);
  const [showSeasonStatsResetModal, setShowSeasonStatsResetModal] = useState(false);
  const [expandedCompletedGameId, setExpandedCompletedGameId] = useState(null);
  const [showPitcherModal, setShowPitcherModal] = useState(false);
  const [showLineupModal, setShowLineupModal] = useState(false);
  const [lineupModalTeam, setLineupModalTeam] = useState('our');
  const [gameOverModal, setGameOverModal] = useState(null); // { title: '경기 종료' | '끝내기', awayScore, homeScore, inningText, completedGame }
  const [gameSummaryShareGame, setGameSummaryShareGame] = useState(null);
  const [gameSummaryImageUrl, setGameSummaryImageUrl] = useState('');
  const [showStartGameModal, setShowStartGameModal] = useState(false);
  const [selectedStartInnings, setSelectedStartInnings] = useState(5);
  const [selectedStartZoneMode, setSelectedStartZoneMode] = useState('catcher');
  const [startGameFromAi, setStartGameFromAi] = useState(false);
  const [runnerAdvancePrompt, setRunnerAdvancePrompt] = useState(null); // { playType: '1루타'|'2루타', baseKey: 'second'|'first', runnerName: string }

  // Admin write-lock states (Vercel ADMIN_PASSWORD)
  const [authRequired, setAuthRequired] = useState(false);
  const [adminPassword, setAdminPassword] = useState(() => {
    try {
      return window.localStorage.getItem(ADMIN_PW_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(true);
  const [showAdminLoginModal, setShowAdminLoginModal] = useState(false);
  const [adminPwInput, setAdminPwInput] = useState('');
  const [adminAuthError, setAdminAuthError] = useState('');
  const [adminAuthLoading, setAdminAuthLoading] = useState(false);

  // Lineup editor sub-states
  const [showQuickAddInLineup, setShowQuickAddInLineup] = useState(false);
  const [quickAddForm, setQuickAddForm] = useState({ name: '', jerseyNumber: '', position: 'LF' });
  const [editingSlotNameId, setEditingSlotNameId] = useState(null);
  const [editingSlotNameVal, setEditingSlotNameVal] = useState('');
  const [slotDeleteTarget, setSlotDeleteTarget] = useState(null); // { team, slotIndex, playerId }

  // Pinch Hitter 3-Step Flow
  const [pinchStep, setPinchStep] = useState(0); // 0=idle, 1=select active batter, 2=confirm prompt, 3=select incoming batter
  const [pinchTargetSlotIdx, setPinchTargetSlotIdx] = useState(null);

  // Tab 2 Review states
  const [editingWarningId, setEditingWarningId] = useState(null);
  const [exceptionPickerWarningId, setExceptionPickerWarningId] = useState(null);
  const [warningEditForm, setWarningEditForm] = useState({ result: '1루타', rbi: 0 });
  const [editingPlayLog, setEditingPlayLog] = useState(null);
  const [editPlayResult, setEditPlayResult] = useState('1루타');
  const [re24TestResult, setRe24TestResult] = useState(() => runSampleMultiChangeRE24Test());
  const [decisionTests, setDecisionTests] = useState(() => runPitcherDecisionUnitTests());

  // Tab 3 AI Balance states (persisted to localStorage so reload never loses teams/settings)
  const initialAiDraftRef = useRef(null);
  if (initialAiDraftRef.current === null) {
    try {
      const rawAi =
        typeof window !== 'undefined' ? window.localStorage.getItem(AI_STATE_STORAGE_KEY) : null;
      initialAiDraftRef.current = rawAi ? JSON.parse(rawAi) : {};
    } catch {
      initialAiDraftRef.current = {};
    }
  }
  const savedAiDraft = initialAiDraftRef.current || {};
  const pendingAiSnapshotRef = useRef(savedAiDraft.aiResultSnapshot || null);

  const [aiPoolPlayerIds, setAiPoolPlayerIds] = useState(() =>
    Array.isArray(savedAiDraft.aiPoolPlayerIds) ? savedAiDraft.aiPoolPlayerIds : []
  );
  const [selectedAttendees, setSelectedAttendees] = useState(() =>
    Array.isArray(savedAiDraft.selectedAttendees) ? savedAiDraft.selectedAttendees : []
  );
  const [friendGroups, setFriendGroups] = useState(() =>
    Array.isArray(savedAiDraft.friendGroups) ? savedAiDraft.friendGroups : []
  ); // [{ id, label, memberIds: [] }]
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [draftGroupMemberIds, setDraftGroupMemberIds] = useState([]);
  const [showAddFromAllModal, setShowAddFromAllModal] = useState(false);
  const [modalPickPlayerIds, setModalPickPlayerIds] = useState([]);
  const [aiModalSearch, setAiModalSearch] = useState('');
  const [aiModalTeamFilter, setAiModalTeamFilter] = useState('all');
  const [preferredPositionsMap, setPreferredPositionsMap] = useState(() =>
    savedAiDraft.preferredPositionsMap && typeof savedAiDraft.preferredPositionsMap === 'object'
      ? savedAiDraft.preferredPositionsMap
      : {}
  ); // { [playerId]: string[] }
  const [openPrefPosPlayerId, setOpenPrefPosPlayerId] = useState(null);
  const [lockedPositionMap, setLockedPositionMap] = useState(() =>
    savedAiDraft.lockedPositionMap && typeof savedAiDraft.lockedPositionMap === 'object'
      ? savedAiDraft.lockedPositionMap
      : {}
  ); // { [playerId]: 'P' | 'C' | ... | 'DH' }
  const [avoidedPositionsMap, setAvoidedPositionsMap] = useState(() =>
    savedAiDraft.avoidedPositionsMap && typeof savedAiDraft.avoidedPositionsMap === 'object'
      ? savedAiDraft.avoidedPositionsMap
      : {}
  ); // { [playerId]: string[] }
  const [prefSelectMode, setPrefSelectMode] = useState('prefer'); // 'prefer' | 'lock' | 'avoid'
  const [swapPosTarget, setSwapPosTarget] = useState(null); // { teamKey: 'A' | 'B', playerId: string } | null
  const [showAiShareModal, setShowAiShareModal] = useState(false);
  const [aiShareTab, setAiShareTab] = useState('matchup'); // 'matchup' | 'fieldA' | 'fieldB'
  const [aiSharePreviews, setAiSharePreviews] = useState({ matchup: '', fieldA: '', fieldB: '' });
  const [aiMode, setAiMode] = useState(() =>
    savedAiDraft.aiMode === 'weighted' ? 'weighted' : 'balanced'
  ); // 'balanced' | 'weighted'
  const [isShuffling, setIsShuffling] = useState(false);
  const [aiResult, setAiResult] = useState(null);

  // Tab 4 Roster states
  const [rosterTeamFilter, setRosterTeamFilter] = useState('all');
  const [rosterSearch, setRosterSearch] = useState('');
  const [showAddPlayerModal, setShowAddPlayerModal] = useState(false);
  const [newPlayerForm, setNewPlayerForm] = useState({
    name: '',
    jerseyNumber: '',
    position: 'P',
    throwsBats: '우투우타',
    tier: 'B',
    team: 'unassigned',
    avatarUrl: null,
  });
  const [editingRosterPlayer, setEditingRosterPlayer] = useState(null);
  const [editRosterForm, setEditRosterForm] = useState({
    name: '',
    jerseyNumber: '',
    position: 'P',
    throwsBats: '우투우타',
    tier: 'B',
    team: 'unassigned',
  });
  const [deletePlayerConfirm, setDeletePlayerConfirm] = useState(null);
  const [resetPlayerConfirm, setResetPlayerConfirm] = useState(null);

  // Tab 5 Stats states
  const [selectedStatPlayerId, setSelectedStatPlayerId] = useState('p_rumae');
  // Compact Season Ranking source inside Tab 5
  const [rankingSource, setRankingSource] = useState('all'); // 'all' | 'completed'
  const [statViewMode, setStatViewMode] = useState('batter'); // 'batter' | 'pitcher'
  const [statZoneFilter, setStatZoneFilter] = useState('catcher'); // 'catcher' | 'strikezone'
  const [showMatchupPanel, setShowMatchupPanel] = useState(false);
  const [matchupRoleTab, setMatchupRoleTab] = useState('asBatter'); // 'asBatter' | 'asPitcher' | 'direct'
  const [matchupBatterId, setMatchupBatterId] = useState('');
  const [matchupPitcherId, setMatchupPitcherId] = useState('');
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [showShareCardModal, setShowShareCardModal] = useState(false);

  // Persist to localStorage (+ sessionStorage fallback & unload flush) so refresh never resets state
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const persistStateSafely = (targetState) => {
    const slimState = {
      ...targetState,
      gameHistoryStack: [],
    };
    const serialized = JSON.stringify(slimState);
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      try {
        const lighterState = {
          ...slimState,
          players: slimState.players.map((p) => ({ ...p, avatarUrl: null })),
        };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lighterState));
      } catch {
        // Ignore storage quota errors
      }
    }
    try {
      window.sessionStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // Ignore sessionStorage errors
    }
  };

  // Cloud DB (Vercel Upstash Redis) automatic sync via /api/state
  const cloudReadyRef = useRef(false);
  const skipNextCloudSaveRef = useRef(false);
  const cloudSaveTimerRef = useRef(null);
  const adminPwRef = useRef(adminPassword);
  adminPwRef.current = adminPassword;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/state', { method: 'GET', cache: 'no-store' });
        if (!res.ok) {
          cloudReadyRef.current = true;
          return;
        }
        const json = await res.json();
        if (cancelled) return;
        const needsAuth = Boolean(json && json.authRequired);
        setAuthRequired(needsAuth);
        if (needsAuth) {
          const savedPw = adminPwRef.current;
          if (savedPw) {
            try {
              const vRes = await fetch('/api/state', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-admin-password': savedPw,
                },
                body: JSON.stringify({ action: 'verify' }),
              });
              if (!cancelled) {
                setIsAdminUnlocked(vRes.ok);
                if (!vRes.ok) {
                  try {
                    window.localStorage.removeItem(ADMIN_PW_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                  setAdminPassword('');
                }
              }
            } catch {
              if (!cancelled) setIsAdminUnlocked(false);
            }
          } else {
            setIsAdminUnlocked(false);
          }
        } else {
          setIsAdminUnlocked(true);
        }

        if (json && json.data && Array.isArray(json.data.players)) {
          const remote = json.data;
          skipNextCloudSaveRef.current = true;
          setState((prev) => ({
            ...prev,
            ...remote,
            regulationInnings: remote.regulationInnings === 7 ? 7 : 5,
            maxExtraInnings: 7,
            offlineMode: true,
            theme: remote.theme === 'light' ? 'light' : 'dark',
            softWarnings: Array.isArray(remote.softWarnings) ? remote.softWarnings : [],
            inningScores: remote.inningScores || { away: {}, home: {} },
            teamHits: remote.teamHits || { away: 0, home: 0 },
            teamErrors: remote.teamErrors || { away: 0, home: 0 },
            teamWalks: remote.teamWalks || { away: 0, home: 0 },
            pitcherPitchCounts: remote.pitcherPitchCounts || {},
            gameHistoryStack: [],
            players: applyAutoTiers(remote.players.map(computeDerivedStats)),
            migratedAllUnassignedV18: true,
          }));
        }
      } catch {
        // Offline or preview environment — silently keep localStorage
      } finally {
        if (!cancelled) cloudReadyRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    persistStateSafely(state);
    if (!cloudReadyRef.current) return;
    if (authRequired && !isAdminUnlocked) return;
    if (skipNextCloudSaveRef.current) {
      skipNextCloudSaveRef.current = false;
      return;
    }
    if (cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);
    cloudSaveTimerRef.current = setTimeout(() => {
      saveToCloudNow(state, false);
    }, 300);
    return () => {
      if (cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);
    };
  }, [state, authRequired, isAdminUnlocked]);

  // Auto-recompress any legacy/heavy Base64 avatar (> maxChars) so POST /api/state never hits Vercel 4.5MB (413) cap
  const recompressAvatarDataUrl = (dataUrl, targetSize = 140, quality = 0.72) =>
    new Promise((resolve) => {
      if (
        typeof dataUrl !== 'string' ||
        !dataUrl.startsWith('data:image/') ||
        dataUrl.startsWith('data:image/svg')
      ) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          const side = Math.min(img.width || targetSize, img.height || targetSize);
          const sx = ((img.width || targetSize) - side) / 2;
          const sy = ((img.height || targetSize) - side) / 2;
          ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);
          const out = canvas.toDataURL('image/jpeg', quality);
          resolve(out && out.length < dataUrl.length ? out : dataUrl);
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });

  const slimHeavyAvatarsInPlayers = async (players = [], maxChars = 22000, size = 140, quality = 0.72) => {
    let compressedCount = 0;
    const nextPlayers = await Promise.all(
      players.map(async (p) => {
        if (
          typeof p.avatarUrl === 'string' &&
          p.avatarUrl.startsWith('data:image/') &&
          !p.avatarUrl.startsWith('data:image/svg') &&
          p.avatarUrl.length > maxChars
        ) {
          const smaller = await recompressAvatarDataUrl(p.avatarUrl, size, quality);
          if (smaller !== p.avatarUrl) {
            compressedCount += 1;
            return { ...p, avatarUrl: smaller };
          }
        }
        return p;
      })
    );
    return { players: nextPlayers, compressedCount };
  };

  const saveToCloudNow = async (targetState, notifySuccess = false) => {
    if (authRequired && !isAdminUnlocked) {
      if (notifySuccess) {
        showToast('읽기 전용 상태입니다. 상단 [잠김] 버튼으로 관리자 인증 후 저장하세요.', 'amber');
      }
      return false;
    }

    // Step 1: Auto-recompress any legacy heavy photos (>22KB) before sending
    let workingPlayers = targetState.players || [];
    let totalCompressed = 0;
    const pass1 = await slimHeavyAvatarsInPlayers(workingPlayers, 22000, 140, 0.72);
    workingPlayers = pass1.players;
    totalCompressed += pass1.compressedCount;

    let payload = {
      ...targetState,
      players: workingPlayers,
      gameHistoryStack: [],
      preGamePlayerStats:
        (targetState.gameTimeline?.length || 0) > 0 ? targetState.preGamePlayerStats : null,
    };
    let bodyStr = JSON.stringify({ data: payload });

    // Step 2: If payload is still over 3.5MB (e.g. many photos), compress avatars more aggressively (104x104)
    if (bodyStr.length > 3_500_000) {
      const pass2 = await slimHeavyAvatarsInPlayers(workingPlayers, 10000, 104, 0.62);
      workingPlayers = pass2.players;
      totalCompressed += pass2.compressedCount;
      payload = { ...payload, players: workingPlayers };
      bodyStr = JSON.stringify({ data: payload });
    }

    // Persist slimmed avatars back to local state & storage so future saves are instant
    if (totalCompressed > 0) {
      skipNextCloudSaveRef.current = true;
      setState((prev) => {
        const avatarById = Object.fromEntries(workingPlayers.map((p) => [p.id, p.avatarUrl]));
        const next = {
          ...prev,
          players: prev.players.map((p) =>
            avatarById[p.id] !== undefined ? { ...p, avatarUrl: avatarById[p.id] } : p
          ),
        };
        persistStateSafely(next);
        return next;
      });
    }

    const headers = { 'Content-Type': 'application/json' };
    if (adminPwRef.current) {
      headers['x-admin-password'] = adminPwRef.current;
    }
    try {
      const res = await fetch('/api/state', {
        method: 'POST',
        headers,
        body: bodyStr,
      });
      if (res.status === 401) {
        setAuthRequired(true);
        setIsAdminUnlocked(false);
        showToast('관리자 인증이 만료되어 서버 저장이 차단되었습니다.', 'amber');
        return false;
      }
      if (res.status === 413) {
        showToast(
          '전송 용량 초과 (413): 등록된 사진 용량이 4.5MB 한도를 넘었습니다. 불필요한 고화질 사진을 줄여주세요.',
          'rose'
        );
        return false;
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        showToast(
          `서버 DB 저장 실패 (${res.status}): ${errJson?.error || '환경변수 확인 필요'}`,
          'rose'
        );
        return false;
      }
      if (notifySuccess) {
        showToast(
          totalCompressed > 0
            ? `기존 사진 ${totalCompressed}장 자동 최적화 후 서버 DB에 저장되었습니다!`
            : `선수 명단(${workingPlayers.length}명)이 서버 DB에 저장되었습니다!`,
          'emerald'
        );
      }
      return true;
    } catch {
      if (notifySuccess) {
        showToast('네트워크 연결 실패 — 이 기기에만 임시 저장되었습니다.', 'amber');
      }
      return false;
    }
  };

  const handleAdminUnlockSubmit = async (e) => {
    e?.preventDefault();
    const candidate = adminPwInput.trim();
    if (!candidate) {
      setAdminAuthError('비밀번호를 입력해 주세요.');
      return;
    }
    setAdminAuthLoading(true);
    setAdminAuthError('');
    try {
      const res = await fetch('/api/state', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': candidate,
        },
        body: JSON.stringify({ action: 'verify' }),
      });
      if (res.ok) {
        setAdminPassword(candidate);
        setIsAdminUnlocked(true);
        setAdminPwInput('');
        setShowAdminLoginModal(false);
        try {
          window.localStorage.setItem(ADMIN_PW_STORAGE_KEY, candidate);
        } catch {
          // ignore
        }
        showToast('관리자 인증 완료! 이제 기록 수정 및 DB 저장이 가능합니다.', 'emerald');
      } else {
        setAdminAuthError('비밀번호가 일치하지 않습니다.');
      }
    } catch {
      setAdminAuthError('서버와 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setAdminAuthLoading(false);
    }
  };

  const handleAdminLockOut = () => {
    setAdminPassword('');
    setIsAdminUnlocked(false);
    setShowAdminLoginModal(false);
    try {
      window.localStorage.removeItem(ADMIN_PW_STORAGE_KEY);
    } catch {
      // ignore
    }
    showToast('관리자 모드가 잠겼습니다 (읽기 전용).', 'slate');
  };

  useEffect(() => {
    const flushOnLeave = () => persistStateSafely(latestStateRef.current);
    window.addEventListener('beforeunload', flushOnLeave);
    window.addEventListener('pagehide', flushOnLeave);
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushOnLeave();
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('beforeunload', flushOnLeave);
      window.removeEventListener('pagehide', flushOnLeave);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, []);

  // Keep AI pool and attendees synced with existing players (start empty until user adds players)
  useEffect(() => {
    if (state.players.length === 0) return;
    const allIds = state.players.map((p) => p.id);
    setAiPoolPlayerIds((prev) => prev.filter((id) => allIds.includes(id)));
    setSelectedAttendees((prev) => prev.filter((id) => allIds.includes(id)));
    setLockedPositionMap((prev) => {
      const next = {};
      Object.entries(prev).forEach(([pid, pos]) => {
        if (allIds.includes(pid)) next[pid] = pos;
      });
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
    setAvoidedPositionsMap((prev) => {
      const next = {};
      Object.entries(prev).forEach(([pid, list]) => {
        if (allIds.includes(pid)) next[pid] = list;
      });
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [state.players]);

  // Keep selectedStatPlayerId valid
  useEffect(() => {
    if (!state.players.some((p) => p.id === selectedStatPlayerId) && state.players.length > 0) {
      setSelectedStatPlayerId(state.players[0].id);
    }
  }, [state.players, selectedStatPlayerId]);

  const showToast = (message, tone = 'emerald') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, tone });
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  };

  const notifyOfflineSave = (customMsg) => {
    if (customMsg) {
      showToast(customMsg, 'emerald');
    } else if (state.offlineMode) {
      showToast('로컬 DB(SQLite)에 0.01초 즉시 저장됨', 'emerald');
    }
  };

  const playerMap = useMemo(() => {
    const map = {};
    state.players.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [state.players]);

  const activeLineup = state.isBottom ? state.opponentLineup : state.ourLineup;
  const activeBatterIdx = state.isBottom ? state.oppBatterIndex : state.ourBatterIndex;
  const filledActiveSlots = activeLineup.filter((s) => s.playerId && playerMap[s.playerId]);
  const safeBatterSlot =
    activeLineup[activeBatterIdx % Math.max(1, activeLineup.length)]?.playerId
      ? activeLineup[activeBatterIdx % Math.max(1, activeLineup.length)]
      : filledActiveSlots[0] || null;
  const currentBatter = safeBatterSlot?.playerId ? playerMap[safeBatterSlot.playerId] : null;

  const getNextBatterSlot = () => {
    if (activeLineup.length === 0) return null;
    for (let step = 1; step <= activeLineup.length; step++) {
      const idx = (activeBatterIdx + step) % activeLineup.length;
      if (activeLineup[idx]?.playerId && playerMap[activeLineup[idx].playerId]) {
        return activeLineup[idx];
      }
    }
    return null;
  };
  const onDeckSlot = getNextBatterSlot();
  const onDeckBatter = onDeckSlot?.playerId ? playerMap[onDeckSlot.playerId] : null;

  const defendingTeam = state.isBottom ? 'our' : 'opponent';
  const activePitcher =
    playerMap[state.activePitcherId] ||
    state.players.find((p) => p.team === defendingTeam) ||
    state.players[0] ||
    null;
  const activePitcherGameLine = state.pitcherGameRuns[activePitcher?.id] || { runs: 0, earned: 0 };
  const activePitcherPitchCount = activePitcher
    ? (state.pitcherPitchCounts?.[activePitcher.id] ?? 0)
    : state.pitchCount || 0;
  const currentRegInnings = state.regulationInnings === 7 ? 7 : 5;
  const currentMaxInnings = 7;

  // Snapshot helper for Undo
  const createSnapshot = (s) => ({
    players: JSON.parse(JSON.stringify(s.players)),
    ourLineup: JSON.parse(JSON.stringify(s.ourLineup)),
    opponentLineup: JSON.parse(JSON.stringify(s.opponentLineup)),
    inning: s.inning,
    isBottom: s.isBottom,
    outs: s.outs,
    balls: s.balls,
    strikes: s.strikes,
    bases: JSON.parse(JSON.stringify(s.bases)),
    awayScore: s.awayScore,
    homeScore: s.homeScore,
    inningScores: JSON.parse(JSON.stringify(s.inningScores || { away: {}, home: {} })),
    teamHits: JSON.parse(JSON.stringify(s.teamHits || { away: 0, home: 0 })),
    teamErrors: JSON.parse(JSON.stringify(s.teamErrors || { away: 0, home: 0 })),
    teamWalks: JSON.parse(JSON.stringify(s.teamWalks || { away: 0, home: 0 })),
    activePitcherId: s.activePitcherId,
    ourCurrentPitcherId: s.ourCurrentPitcherId,
    oppCurrentPitcherId: s.oppCurrentPitcherId,
    ourBatterIndex: s.ourBatterIndex,
    oppBatterIndex: s.oppBatterIndex,
    pitchCount: s.pitchCount,
    pitcherPitchCounts: JSON.parse(JSON.stringify(s.pitcherPitchCounts || {})),
    inningWalks: s.inningWalks,
    virtualOuts: s.virtualOuts,
    pitcherGameRuns: JSON.parse(JSON.stringify(s.pitcherGameRuns)),
    gameTimeline: JSON.parse(JSON.stringify(s.gameTimeline)),
    re24Events: JSON.parse(JSON.stringify(s.re24Events || [])),
    softWarnings: JSON.parse(JSON.stringify(s.softWarnings || [])),
    decisionEvents: JSON.parse(JSON.stringify(s.decisionEvents || [])),
  });

  const advanceBatterIndex = (lineup, currentIdx) => {
    if (!lineup.length) return 0;
    for (let step = 1; step <= lineup.length; step++) {
      const next = (currentIdx + step) % lineup.length;
      if (lineup[next]?.playerId) return next;
    }
    return (currentIdx + 1) % lineup.length;
  };

  // Core Game-End Reset helper (keeps career stats!)
  const buildGameEndResetState = (prev, updatedPlayers, title, finalAway, finalHome, options = {}) => {
    const isColdGame = Boolean(options.isColdGame);
    const firstOppPitcher =
      updatedPlayers.find((p) => p.id === prev.oppDedicatedPitcherId)?.id ||
      updatedPlayers.find((p) => p.team === 'opponent' && p.pitcherEligible)?.id ||
      updatedPlayers.find((p) => p.team === 'opponent')?.id ||
      '';
    const firstOurPitcher =
      updatedPlayers.find((p) => p.id === prev.ourDedicatedPitcherId)?.id ||
      updatedPlayers.find((p) => p.team === 'our' && p.pitcherEligible)?.id ||
      updatedPlayers.find((p) => p.team === 'our')?.id ||
      '';

    const regInnings = prev.regulationInnings === 7 ? 7 : 5;
    const decisionEngine = new PitcherDecisionEngine({ scheduledInnings: regInnings });
    const decision = decisionEngine.evaluateGame({
      events: prev.decisionEvents || [],
      finalAwayScore: finalAway,
      finalHomeScore: finalHome,
      isColdGame,
    });

    const gameZoneMode = prev.zoneMode === 'strikezone' ? 'strikezone' : 'catcher';
    const decisionPKey = gameZoneMode === 'strikezone' ? 'szPitcherRaw' : 'pitcherRaw';
    const finalPlayers = updatedPlayers.map((p) => {
      let changed = false;
      const pr = { ...(p[decisionPKey] || createEmptyPitcherRaw()) };
      if (decision.winning_pitcher_id && p.id === decision.winning_pitcher_id) {
        pr.wins = (pr.wins || 0) + 1;
        changed = true;
      }
      if (decision.losing_pitcher_id && p.id === decision.losing_pitcher_id) {
        pr.losses = (pr.losses || 0) + 1;
        changed = true;
      }
      if (decision.save_pitcher_id && p.id === decision.save_pitcher_id) {
        pr.saves = (pr.saves || 0) + 1;
        changed = true;
      }
      if (decision.hold_pitcher_ids?.includes(p.id)) {
        pr.holds = (pr.holds || 0) + 1;
        changed = true;
      }
      return changed ? computeDerivedStats({ ...p, [decisionPKey]: pr }) : p;
    });
    const tieredFinalPlayers = applyAutoTiers(finalPlayers);

    const pNameById = (pid) =>
      finalPlayers.find((x) => x.id === pid)?.name ||
      prev.players.find((x) => x.id === pid)?.name ||
      null;

    const rbiMapAway = {};
    const rbiMapHome = {};
    const awayPartSet = new Set();
    const homePartSet = new Set();

    (prev.ourLineup || []).forEach((s) => {
      const nm = pNameById(s.playerId);
      if (nm) awayPartSet.add(nm);
    });
    (prev.opponentLineup || []).forEach((s) => {
      const nm = pNameById(s.playerId);
      if (nm) homePartSet.add(nm);
    });
    [prev.ourCurrentPitcherId, prev.ourDedicatedPitcherId].forEach((pid) => {
      const nm = pNameById(pid);
      if (nm) awayPartSet.add(nm);
    });
    [prev.oppCurrentPitcherId, prev.oppDedicatedPitcherId].forEach((pid) => {
      const nm = pNameById(pid);
      if (nm) homePartSet.add(nm);
    });

    (prev.gameTimeline || []).forEach((log) => {
      const bName = pNameById(log.batterId);
      const pName = pNameById(log.pitcherId);
      if (log.isBottom) {
        if (bName) homePartSet.add(bName);
        if (pName) awayPartSet.add(pName);
        if (log.rbi > 0 && bName) {
          rbiMapHome[bName] = (rbiMapHome[bName] || 0) + log.rbi;
        }
      } else {
        if (bName) awayPartSet.add(bName);
        if (pName) homePartSet.add(pName);
        if (log.rbi > 0 && bName) {
          rbiMapAway[bName] = (rbiMapAway[bName] || 0) + log.rbi;
        }
      }
    });

    const sortRbiMap = (m) =>
      Object.entries(m)
        .map(([name, rbi]) => ({ name, rbi }))
        .sort((a, b) => b.rbi - a.rbi);

    const todayStr = new Date().toISOString().slice(0, 10);
    const newCompletedGame = {
      id: `game_${Date.now()}`,
      gameNumber: (prev.completedGames?.length || 0) + 1,
      date: todayStr,
      zoneMode: gameZoneMode,
      regulationInnings: regInnings,
      awayScore: finalAway,
      homeScore: finalHome,
      inningScores: JSON.parse(JSON.stringify(prev.inningScores || { away: {}, home: {} })),
      teamHits: { ...(prev.teamHits || { away: 0, home: 0 }) },
      teamErrors: { ...(prev.teamErrors || { away: 0, home: 0 }) },
      teamWalks: { ...(prev.teamWalks || { away: 0, home: 0 }) },
      title,
      inningText: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
      decision,
      decisionNames: {
        win: pNameById(decision.winning_pitcher_id),
        loss: pNameById(decision.losing_pitcher_id),
        save: pNameById(decision.save_pitcher_id),
        holds: (decision.hold_pitcher_ids || []).map(pNameById).filter(Boolean),
      },
      rbiLeaders: {
        away: sortRbiMap(rbiMapAway),
        home: sortRbiMap(rbiMapHome),
      },
      participants: {
        away: Array.from(awayPartSet),
        home: Array.from(homePartSet),
      },
      gameLogs: JSON.parse(JSON.stringify(prev.gameTimeline || [])),
    };

    setGameOverModal({
      title,
      awayScore: finalAway,
      homeScore: finalHome,
      inningText: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
      decision,
      completedGame: newCompletedGame,
    });

    return {
      ...prev,
      players: tieredFinalPlayers,
      decisionEvents: [
        { type: 'PITCHER_ENTER', defendingTeam: 'home', pitcherId: firstOppPitcher, pitcherName: finalPlayers.find((x) => x.id === firstOppPitcher)?.name || '투수', inning: 1 },
        { type: 'PITCHER_ENTER', defendingTeam: 'away', pitcherId: firstOurPitcher, pitcherName: finalPlayers.find((x) => x.id === firstOurPitcher)?.name || '투수', inning: 1 },
      ],
      inning: 1,
      isBottom: false,
      outs: 0,
      balls: 0,
      strikes: 0,
      bases: { first: null, second: null, third: null },
      awayScore: 0,
      homeScore: 0,
      inningScores: { away: {}, home: {} },
      teamHits: { away: 0, home: 0 },
      teamErrors: { away: 0, home: 0 },
      teamWalks: { away: 0, home: 0 },
      activePitcherId: firstOppPitcher,
      ourCurrentPitcherId: firstOurPitcher,
      oppCurrentPitcherId: firstOppPitcher,
      ourBatterIndex: 0,
      oppBatterIndex: 0,
      pitchCount: 0,
      pitcherPitchCounts: {},
      inningWalks: 0,
      virtualOuts: 0,
      pitcherGameRuns: {},
      gameTimeline: [],
      gameHistoryStack: [],
      preGamePlayerStats: capturePreGameStatsSnapshot(tieredFinalPlayers),
      completedGames: [newCompletedGame, ...(prev.completedGames || [])],
    };
  };

  // Helper to apply half-inning switch
  const performHalfInningSwitch = (prev, updatedPlayers, extraLogNote) => {
    const wasBottom = prev.isBottom;
    const currentInning = prev.inning;

    const regInnings = prev.regulationInnings === 7 ? 7 : 5;
    const maxInnings = 7;

    // Automatic 10-run Mercy Rule (5이닝: 3회말 이후, 7이닝: 4회말 이후 10점차 이상)
    const coldMinInning = regInnings === 7 ? 4 : 3;
    if (currentInning >= coldMinInning && !wasBottom && prev.homeScore - prev.awayScore >= 10) {
      return buildGameEndResetState(prev, updatedPlayers, '자동 콜드게임 (10점차)', prev.awayScore, prev.homeScore, { isColdGame: true });
    }
    if (currentInning >= coldMinInning && wasBottom && Math.abs(prev.awayScore - prev.homeScore) >= 10) {
      return buildGameEndResetState(prev, updatedPlayers, '자동 콜드게임 (10점차)', prev.awayScore, prev.homeScore, { isColdGame: true });
    }

    // Dynamic 5-inning (max 7 extra) or 7-inning (no extra) game-end rules at 3 outs
    if (currentInning >= regInnings && !wasBottom && prev.homeScore > prev.awayScore) {
      return buildGameEndResetState(prev, updatedPlayers, '경기 종료', prev.awayScore, prev.homeScore);
    }
    if (currentInning >= regInnings && wasBottom) {
      if (prev.awayScore > prev.homeScore) {
        return buildGameEndResetState(prev, updatedPlayers, '경기 종료', prev.awayScore, prev.homeScore);
      }
      if (currentInning >= maxInnings && prev.awayScore === prev.homeScore) {
        return buildGameEndResetState(prev, updatedPlayers, '무승부 경기 종료', prev.awayScore, prev.homeScore);
      }
    }

    const nextIsBottom = !wasBottom;
    const nextInning = wasBottom ? currentInning + 1 : currentInning;
    const nextDefTeam = nextIsBottom ? 'our' : 'opponent';
    const preferredPitcherId = nextIsBottom ? prev.ourCurrentPitcherId : prev.oppCurrentPitcherId;
    const fallbackPitcher =
      updatedPlayers.find((p) => p.id === preferredPitcherId)?.id ||
      updatedPlayers.find((p) => p.team === nextDefTeam && p.pitcherEligible)?.id ||
      updatedPlayers.find((p) => p.team === nextDefTeam)?.id ||
      prev.activePitcherId;
    const nextPitcherCount = prev.pitcherPitchCounts?.[fallbackPitcher] ?? 0;

    if (currentInning >= regInnings && wasBottom && prev.homeScore === prev.awayScore) {
      showToast(`연장전 돌입! ${nextInning}회초 시작 (최대 ${maxInnings}회)`, 'amber');
    } else if (extraLogNote) {
      showToast(extraLogNote, 'emerald');
    }

    return {
      ...prev,
      players: updatedPlayers,
      inning: nextInning,
      isBottom: nextIsBottom,
      outs: 0,
      virtualOuts: 0,
      balls: 0,
      strikes: 0,
      bases: { first: null, second: null, third: null },
      inningWalks: 0,
      activePitcherId: fallbackPitcher,
      pitchCount: nextPitcherCount,
      re24Events: [
        ...(prev.re24Events || []),
        { type: 'INNING_END' },
        {
          type: 'INNING_START',
          pitcherId: fallbackPitcher,
          pitcherName: updatedPlayers.find((p) => p.id === fallbackPitcher)?.name || fallbackPitcher,
        },
      ],
    };
  };

  // Manual half-inning switch button
  const handleManualHalfSwitch = () => {
    setState((prev) => {
      const snap = createSnapshot(prev);
      const next = performHalfInningSwitch(prev, prev.players, '공수 교대 완료! 라인업 및 투수가 자동 전환되었습니다.');
      return {
        ...next,
        gameHistoryStack: [...prev.gameHistoryStack, snap],
      };
    });
  };

  // Undo last action
  const handleUndo = () => {
    if (state.gameHistoryStack.length === 0) return;
    setState((prev) => {
      const stack = [...prev.gameHistoryStack];
      const last = stack.pop();
      if (!last) return prev;
      return {
        ...prev,
        ...last,
        players: last.players.map(computeDerivedStats),
        gameHistoryStack: stack,
      };
    });
    showToast('이전 기록 상태로 되돌렸습니다', 'amber');
  };

  // Handle hit button click with situational runner-scoring confirmation
  const handleHitButtonClick = (hitType) => {
    if (!currentBatter) {
      showToast('현재 타석에 배정된 선수가 없습니다. 라인업을 확인하세요.', 'rose');
      return;
    }
    if (hitType === '1루타' && state.bases.second) {
      const rName = state.bases.second.playerId ? playerMap[state.bases.second.playerId]?.name : '';
      setRunnerAdvancePrompt({ playType: '1루타', baseKey: 'second', runnerName: rName || '2루 주자' });
      return;
    }
    if (hitType === '2루타' && state.bases.first) {
      const rName = state.bases.first.playerId ? playerMap[state.bases.first.playerId]?.name : '';
      setRunnerAdvancePrompt({ playType: '2루타', baseKey: 'first', runnerName: rName || '1루 주자' });
      return;
    }
    recordPlay(hitType);
  };

  // Record a full plate appearance / play
  const recordPlay = (playType, customToast, options = {}) => {
    if (!currentBatter) {
      showToast('현재 타석에 배정된 선수가 없습니다. 라인업을 확인하세요.', 'rose');
      return;
    }

    setState((prev) => {
      const snap = createSnapshot(prev);
      const playersCopy = JSON.parse(JSON.stringify(prev.players));
      const pIdxMap = {};
      playersCopy.forEach((p, i) => {
        pIdxMap[p.id] = i;
      });

      const batterObj = playersCopy[pIdxMap[currentBatter.id]];
      const pitcherObj = activePitcher ? playersCopy[pIdxMap[activePitcher.id]] : null;

      let nextOuts = prev.outs;
      let nextVirtualOuts = prev.virtualOuts;
      let nextInningWalks = prev.inningWalks;
      let nextAway = prev.awayScore;
      let nextHome = prev.homeScore;
      const nextInningScores = {
        away: { ...(prev.inningScores?.away || {}) },
        home: { ...(prev.inningScores?.home || {}) },
      };
      const nextTeamHits = { ...(prev.teamHits || { away: 0, home: 0 }) };
      const nextTeamErrors = { ...(prev.teamErrors || { away: 0, home: 0 }) };
      const nextTeamWalks = { ...(prev.teamWalks || { away: 0, home: 0 }) };
      const regInnings = prev.regulationInnings === 7 ? 7 : 5;
      const nextBases = {
        first: prev.bases.first ? { ...prev.bases.first } : null,
        second: prev.bases.second ? { ...prev.bases.second } : null,
        third: prev.bases.third ? { ...prev.bases.third } : null,
      };
      const nextPitcherGameRuns = JSON.parse(JSON.stringify(prev.pitcherGameRuns));
      const newRe24Runs = [];
      const newDecisionEvs = [];
      const bKey = prev.zoneMode === 'strikezone' ? 'szBatterRaw' : 'batterRaw';
      const pKey = prev.zoneMode === 'strikezone' ? 'szPitcherRaw' : 'pitcherRaw';
      const curDefTeamKey = prev.isBottom ? 'away' : 'home';
      const curScoreTeamKey = prev.isBottom ? 'home' : 'away';

      const addRunForRunner = (runner) => {
        if (!runner) return { scored: 0, earned: 0 };
        const isEarned = !runner.reachedOnError && nextVirtualOuts < 3;
        if (prev.isBottom) nextHome += 1;
        else nextAway += 1;

        if (runner.playerId && pIdxMap[runner.playerId] !== undefined) {
          playersCopy[pIdxMap[runner.playerId]][bKey].runs += 1;
        }
        const respId = runner.responsiblePitcherId || pitcherObj?.id;
        if (respId && pIdxMap[respId] !== undefined) {
          playersCopy[pIdxMap[respId]][pKey].runsAllowed += 1;
          if (isEarned) {
            playersCopy[pIdxMap[respId]][pKey].earnedRuns += 1;
          }
          if (!nextPitcherGameRuns[respId]) nextPitcherGameRuns[respId] = { runs: 0, earned: 0 };
          nextPitcherGameRuns[respId].runs += 1;
          if (isEarned) nextPitcherGameRuns[respId].earned += 1;
        }
        newRe24Runs.push({
          type: 'RUN_SCORED',
          runnerResponsiblePitcherId: respId,
          activePitcherId: pitcherObj?.id || null,
          activePitcherName: pitcherObj?.name || '투수',
        });
        newDecisionEvs.push({
          type: 'RUN',
          scoringTeam: curScoreTeamKey,
          responsiblePitcherId: respId,
          inning: prev.inning,
          isBottom: prev.isBottom,
          isWalkOff: prev.inning >= regInnings && prev.isBottom && nextHome > nextAway,
        });
        return { scored: 1, earned: isEarned ? 1 : 0 };
      };

      let runsScoredOnPlay = 0;
      let earnedRunsOnPlay = 0;
      let rbiOnPlay = 0;
      let shouldAdvanceBatter = true;
      let playLabel = playType;

      const makeRunner = (reachedOnError = false) => ({
        playerId: batterObj.id,
        responsiblePitcherId: pitcherObj?.id || null,
        reachedOnError,
      });

      if (playType === '1루타' || playType === '2루타' || playType === '3루타' || playType === '홈런') {
        const advanceSteps = playType === '1루타' ? 1 : playType === '2루타' ? 2 : playType === '3루타' ? 3 : 4;
        if (prev.isBottom) nextTeamHits.home += 1;
        else nextTeamHits.away += 1;
        batterObj[bKey].pa += 1;
        batterObj[bKey].ab += 1;
        if (advanceSteps === 1) batterObj[bKey].singles += 1;
        if (advanceSteps === 2) batterObj[bKey].doubles += 1;
        if (advanceSteps === 3) batterObj[bKey].triples += 1;
        if (advanceSteps === 4) batterObj[bKey].hr += 1;

        if (pitcherObj) {
          pitcherObj[pKey].battersFaced += 1;
          pitcherObj[pKey].hitsAllowed += 1;
          pitcherObj[pKey].oppTotalBases = (pitcherObj[pKey].oppTotalBases || 0) + advanceSteps;
        }

        const runnersToAdvance = [
          { base: 3, runner: nextBases.third },
          { base: 2, runner: nextBases.second },
          { base: 1, runner: nextBases.first },
        ];
        nextBases.first = null;
        nextBases.second = null;
        nextBases.third = null;

        runnersToAdvance.forEach(({ base, runner }) => {
          if (!runner) return;
          let target = base + advanceSteps;
          if (playType === '1루타' && base === 2 && options.extraScoreFromBase === 'second') {
            target = 4;
          } else if (playType === '2루타' && base === 1 && options.extraScoreFromBase === 'first') {
            target = 4;
          }
          if (target >= 4) {
            const res = addRunForRunner(runner);
            runsScoredOnPlay += res.scored;
            earnedRunsOnPlay += res.earned;
            rbiOnPlay += res.scored;
          } else if (target === 3) {
            nextBases.third = runner;
          } else if (target === 2) {
            nextBases.second = runner;
          }
        });

        if (advanceSteps === 4) {
          const res = addRunForRunner(makeRunner(false));
          runsScoredOnPlay += res.scored;
          earnedRunsOnPlay += res.earned;
          rbiOnPlay += res.scored;
        } else if (advanceSteps === 3) {
          nextBases.third = makeRunner(false);
        } else if (advanceSteps === 2) {
          nextBases.second = makeRunner(false);
        } else {
          nextBases.first = makeRunner(false);
        }

        batterObj[bKey].rbi += rbiOnPlay;
      } else if (playType === '볼넷' || playType === '사구') {
        batterObj[bKey].pa += 1;
        if (playType === '볼넷') {
          batterObj[bKey].walks += 1;
        } else {
          batterObj[bKey].hbp += 1;
        }
        if (prev.isBottom) nextTeamWalks.home += 1;
        else nextTeamWalks.away += 1;
        nextInningWalks += 1;

        if (pitcherObj) {
          pitcherObj[pKey].battersFaced += 1;
          pitcherObj[pKey].bb += 1;
        }

        // Forced advance only
        if (nextBases.first) {
          if (nextBases.second) {
            if (nextBases.third) {
              const res = addRunForRunner(nextBases.third);
              runsScoredOnPlay += res.scored;
              earnedRunsOnPlay += res.earned;
              rbiOnPlay += res.scored;
            }
            nextBases.third = nextBases.second;
          }
          nextBases.second = nextBases.first;
        }
        nextBases.first = makeRunner(false);
        batterObj[bKey].rbi += rbiOnPlay;
      } else if (playType === '실책 출루') {
        if (prev.isBottom) nextTeamErrors.away += 1;
        else nextTeamErrors.home += 1;
        batterObj[bKey].pa += 1;
        batterObj[bKey].ab += 1;
        nextVirtualOuts += 1;
        if (pitcherObj) {
          pitcherObj[pKey].battersFaced += 1;
        }
        if (nextBases.third) {
          const res = addRunForRunner({ ...nextBases.third, reachedOnError: true });
          runsScoredOnPlay += res.scored;
          earnedRunsOnPlay += res.earned;
        }
        nextBases.third = nextBases.second;
        nextBases.second = nextBases.first;
        nextBases.first = makeRunner(true);
      } else if (playType === '포수 타격방해') {
        // Rule C: reaches 1B with reachedOnError: true, no official AB charged
        batterObj[bKey].pa += 1;
        if (pitcherObj) {
          pitcherObj[pKey].battersFaced += 1;
        }
        if (nextBases.first) {
          if (nextBases.second) {
            if (nextBases.third) {
              const res = addRunForRunner({ ...nextBases.third, reachedOnError: true });
              runsScoredOnPlay += res.scored;
              earnedRunsOnPlay += res.earned;
            }
            nextBases.third = nextBases.second;
          }
          nextBases.second = nextBases.first;
        }
        nextBases.first = makeRunner(true);
      } else if (playType === '삼진' || playType === '땅볼 아웃' || playType === '뜬공 아웃' || playType === '직선타') {
        batterObj[bKey].pa += 1;
        batterObj[bKey].ab += 1;
        nextOuts += 1;
        nextVirtualOuts += 1;
        if (pitcherObj) {
          pitcherObj[pKey].battersFaced += 1;
          pitcherObj[pKey].pitchingOuts += 1;
          if (playType === '삼진') pitcherObj[pKey].so += 1;
        }
      } else if (playType === '병살타') {
        if (prev.outs >= 2) return prev;
        batterObj[bKey].pa += 1;
        batterObj[bKey].ab += 1;
        nextOuts += 2;
        nextVirtualOuts += 2;
        if (pitcherObj) {
          pitcherObj[pKey].battersFaced += 1;
          pitcherObj[pKey].pitchingOuts += 2;
        }
        // Clear lead forced runner
        if (nextBases.first) nextBases.first = null;
        else if (nextBases.second) nextBases.second = null;
        else if (nextBases.third) nextBases.third = null;
      } else if (playType === '번트') {
        batterObj[bKey].pa += 1;
        nextOuts += 1;
        nextVirtualOuts += 1;

        if (pitcherObj) {
          pitcherObj[pKey].battersFaced += 1;
          pitcherObj[pKey].pitchingOuts += 1;
        }

        // Advance all base runners by 1 base (3B -> Home if < 3 outs, 2B -> 3B, 1B -> 2B)
        const prevThird = nextBases.third;
        const prevSecond = nextBases.second;
        const prevFirst = nextBases.first;

        nextBases.third = prevSecond;
        nextBases.second = prevFirst;
        nextBases.first = null;

        if (prevThird && nextOuts < 3) {
          const res = addRunForRunner(prevThird);
          runsScoredOnPlay += res.scored;
          earnedRunsOnPlay += res.earned;
          rbiOnPlay += res.scored;
          batterObj[bKey].rbi += rbiOnPlay;
        }
      } else if (playType === '희생플라이') {
        batterObj[bKey].pa += 1;
        batterObj[bKey].sf += 1;
        batterObj[bKey].rbi += 1;
        rbiOnPlay = 1;
        nextOuts += 1;
        nextVirtualOuts += 1;

        if (prev.isBottom) nextHome += 1;
        else nextAway += 1;
        runsScoredOnPlay = 1;
        earnedRunsOnPlay = 1;

        let respPitcherId = pitcherObj?.id || null;
        if (nextBases.third) {
          if (nextBases.third.playerId && pIdxMap[nextBases.third.playerId] !== undefined) {
            playersCopy[pIdxMap[nextBases.third.playerId]][bKey].runs += 1;
          }
          if (nextBases.third.responsiblePitcherId) {
            respPitcherId = nextBases.third.responsiblePitcherId;
          }
          nextBases.third = null;
        }

        if (pitcherObj) {
          pitcherObj[pKey].battersFaced += 1;
          pitcherObj[pKey].pitchingOuts += 1;
        }
        if (respPitcherId && pIdxMap[respPitcherId] !== undefined) {
          playersCopy[pIdxMap[respPitcherId]][pKey].runsAllowed += 1;
          playersCopy[pIdxMap[respPitcherId]][pKey].earnedRuns += 1;
          if (!nextPitcherGameRuns[respPitcherId]) {
            nextPitcherGameRuns[respPitcherId] = { runs: 0, earned: 0 };
          }
          nextPitcherGameRuns[respPitcherId].runs += 1;
          nextPitcherGameRuns[respPitcherId].earned += 1;
          newRe24Runs.push({
            type: 'RUN_SCORED',
            runnerResponsiblePitcherId: respPitcherId,
            activePitcherId: pitcherObj?.id || respPitcherId,
            activePitcherName: pitcherObj?.name || '투수',
          });
        }
      } else if (playType === '+1 타점') {
        shouldAdvanceBatter = false;
        batterObj[bKey].rbi += 1;
        rbiOnPlay = 1;
        runsScoredOnPlay = 1;
        earnedRunsOnPlay = 1;
        if (prev.isBottom) nextHome += 1;
        else nextAway += 1;
        if (pitcherObj) {
          pitcherObj[pKey].runsAllowed += 1;
          pitcherObj[pKey].earnedRuns += 1;
          if (!nextPitcherGameRuns[pitcherObj.id]) {
            nextPitcherGameRuns[pitcherObj.id] = { runs: 0, earned: 0 };
          }
          nextPitcherGameRuns[pitcherObj.id].runs += 1;
          nextPitcherGameRuns[pitcherObj.id].earned += 1;
          newRe24Runs.push({
            type: 'RUN_SCORED',
            runnerResponsiblePitcherId: pitcherObj.id,
            activePitcherId: pitcherObj.id,
            activePitcherName: pitcherObj.name,
          });
        }
        playLabel = '타점 추가 (+1 타점 · 자책 +1)';
      }

      const recomputedPlayers = applyAutoTiers(playersCopy.map(computeDerivedStats));

      const newLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        inning: prev.inning,
        isBottom: prev.isBottom,
        batterId: batterObj.id,
        pitcherId: pitcherObj?.id || null,
        result: playLabel,
        rbi: rbiOnPlay,
        runsScored: runsScoredOnPlay,
        earnedRuns: earnedRunsOnPlay,
        note:
          runsScoredOnPlay > 0
            ? `${runsScoredOnPlay}득점 (자책 ${earnedRunsOnPlay} / 비자책 ${runsScoredOnPlay - earnedRunsOnPlay})`
            : playType === '실책 출루'
            ? `실책 출루 (가상 아웃 ${nextVirtualOuts})`
            : playType === '포수 타격방해'
            ? '포수 타격방해 출루 (비자책 주자 / 타수 미산입)'
            : playType === '번트'
            ? '희생번트 (아웃 +1 · 루상 주자 1루씩 진루)'
            : '',
        timestamp: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
        type: 'play',
      };

      const updatedTimeline = [newLog, ...prev.gameTimeline];
      const nextSoftWarnings =
        playType === '+1 타점'
          ? [
              {
                id: `warn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                logId: newLog.id,
                inningText: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
                batterOrder:
                  ((prev.isBottom ? prev.oppBatterIndex : prev.ourBatterIndex) %
                    Math.max(1, (prev.isBottom ? prev.opponentLineup : prev.ourLineup).length)) +
                  1,
                batterName: batterObj.name,
                basesEmpty: !prev.bases.first && !prev.bases.second && !prev.bases.third,
                status: 'pending',
                reason: '',
                result: playLabel,
                rbi: 1,
              },
              ...(prev.softWarnings || []),
            ]
          : prev.softWarnings || [];
      const nextOurBatterIdx =
        !prev.isBottom && shouldAdvanceBatter
          ? advanceBatterIndex(prev.ourLineup, prev.ourBatterIndex)
          : prev.ourBatterIndex;
      const nextOppBatterIdx =
        prev.isBottom && shouldAdvanceBatter
          ? advanceBatterIndex(prev.opponentLineup, prev.oppBatterIndex)
          : prev.oppBatterIndex;

      const outsAddedThisPlay = nextOuts - prev.outs;
      if (outsAddedThisPlay > 0 && pitcherObj) {
        newDecisionEvs.push({
          type: 'OUT',
          defendingTeam: curDefTeamKey,
          pitcherId: pitcherObj.id,
          outsCount: outsAddedThisPlay,
          isStrikeout: playType === '삼진',
        });
      }
      const combinedDecisionEvents = [...(prev.decisionEvents || []), ...newDecisionEvs];

      const ensuredPreGameStats =
        prev.preGamePlayerStats && Object.keys(prev.preGamePlayerStats).length > 0 && (prev.gameTimeline?.length || 0) > 0
          ? prev.preGamePlayerStats
          : capturePreGameStatsSnapshot(prev.players);

      // Walk-off check: Bottom of regulation+ and Home takes lead
      if (prev.inning >= regInnings && prev.isBottom && nextHome > nextAway) {
        const resetState = buildGameEndResetState(
          { ...prev, gameTimeline: updatedTimeline, softWarnings: nextSoftWarnings, decisionEvents: combinedDecisionEvents, preGamePlayerStats: ensuredPreGameStats },
          recomputedPlayers,
          '끝내기',
          nextAway,
          nextHome
        );
        return resetState;
      }

      // Immediate 10-run Auto Cold Game check: Bottom of coldMinInning+ (5이닝→3회말, 7이닝→4회말) and Home leads by 10+
      const coldMinInning = regInnings === 7 ? 4 : 3;
      if (prev.inning >= coldMinInning && prev.isBottom && nextHome - nextAway >= 10) {
        return buildGameEndResetState(
          { ...prev, gameTimeline: updatedTimeline, softWarnings: nextSoftWarnings, decisionEvents: combinedDecisionEvents, preGamePlayerStats: ensuredPreGameStats },
          recomputedPlayers,
          '자동 콜드게임 (10점차)',
          nextAway,
          nextHome,
          { isColdGame: true }
        );
      }

      const intermediate = {
        ...prev,
        players: recomputedPlayers,
        outs: nextOuts,
        virtualOuts: nextVirtualOuts,
        balls: shouldAdvanceBatter ? 0 : prev.balls,
        strikes: shouldAdvanceBatter ? 0 : prev.strikes,
        bases: nextBases,
        awayScore: nextAway,
        homeScore: nextHome,
        inningScores: (() => {
          const side = prev.isBottom ? 'home' : 'away';
          const delta = prev.isBottom ? nextHome - prev.homeScore : nextAway - prev.awayScore;
          if (delta > 0) {
            nextInningScores[side][prev.inning] = (nextInningScores[side][prev.inning] || 0) + delta;
          } else if (nextInningScores[side][prev.inning] === undefined) {
            nextInningScores[side][prev.inning] = 0;
          }
          return nextInningScores;
        })(),
        teamHits: nextTeamHits,
        teamErrors: nextTeamErrors,
        teamWalks: nextTeamWalks,
        inningWalks: nextInningWalks,
        ourBatterIndex: nextOurBatterIdx,
        oppBatterIndex: nextOppBatterIdx,
        ...(() => {
          const nextCounts = { ...(prev.pitcherPitchCounts || {}) };
          const pid = pitcherObj?.id || prev.activePitcherId;
          const curCount = pid ? (nextCounts[pid] ?? 0) : (prev.pitchCount || 0);
          const updatedCount = curCount + (playType === '+1 타점' ? 0 : 1);
          if (pid) nextCounts[pid] = updatedCount;
          return { pitchCount: updatedCount, pitcherPitchCounts: nextCounts };
        })(),
        pitcherGameRuns: nextPitcherGameRuns,
        preGamePlayerStats: ensuredPreGameStats,
        gameTimeline: updatedTimeline,
        softWarnings: nextSoftWarnings,
        re24Events: [...(prev.re24Events || []), ...newRe24Runs],
        decisionEvents: combinedDecisionEvents,
        gameHistoryStack: [...prev.gameHistoryStack, snap],
      };

      // 3-Out auto half-inning switch or 9th+ game end
      if (nextOuts >= 3) {
        const afterSwitch = performHalfInningSwitch(
          intermediate,
          recomputedPlayers,
          customToast || '3아웃 공수 교대! 다음 이닝으로 전환됩니다.'
        );
        return {
          ...afterSwitch,
          gameHistoryStack: afterSwitch.gameHistoryStack.length === 0 ? [] : intermediate.gameHistoryStack,
        };
      }

      if (playType === '+1 타점') {
        showToast('1타점(자책 +1) 기록됨 · 경기 기록에 새 힌트 경고가 추가되었습니다', 'amber');
      } else {
        notifyOfflineSave(customToast);
      }
      return intermediate;
    });
  };

  // BSO Count Buttons (+1 볼 / +1 스트라이크 / 파울 / 카운트 리셋)
  const handleAddBall = () => {
    if (state.balls + 1 >= 4) {
      recordPlay('볼넷', '볼 4개! 자동 볼넷 출루 처리됨');
      return;
    }
    setState((prev) => {
      const nextCounts = { ...(prev.pitcherPitchCounts || {}) };
      const pid = prev.activePitcherId;
      const updatedCount = (pid ? (nextCounts[pid] ?? 0) : (prev.pitchCount || 0)) + 1;
      if (pid) nextCounts[pid] = updatedCount;
      return {
        ...prev,
        balls: prev.balls + 1,
        pitchCount: updatedCount,
        pitcherPitchCounts: nextCounts,
        gameHistoryStack: [...prev.gameHistoryStack, createSnapshot(prev)],
      };
    });
    notifyOfflineSave();
  };

  const handleAddStrike = () => {
    if (state.strikes + 1 >= 3) {
      recordPlay('삼진', '스트라이크 3개! 삼진 아웃 처리됨');
      return;
    }
    setState((prev) => {
      const nextCounts = { ...(prev.pitcherPitchCounts || {}) };
      const pid = prev.activePitcherId;
      const updatedCount = (pid ? (nextCounts[pid] ?? 0) : (prev.pitchCount || 0)) + 1;
      if (pid) nextCounts[pid] = updatedCount;
      return {
        ...prev,
        strikes: prev.strikes + 1,
        pitchCount: updatedCount,
        pitcherPitchCounts: nextCounts,
        gameHistoryStack: [...prev.gameHistoryStack, createSnapshot(prev)],
      };
    });
    notifyOfflineSave();
  };

  const handleAddFoul = () => {
    const atTwoStrikes = state.strikes >= 2;
    setState((prev) => {
      const nextCounts = { ...(prev.pitcherPitchCounts || {}) };
      const pid = prev.activePitcherId;
      const updatedCount = (pid ? (nextCounts[pid] ?? 0) : (prev.pitchCount || 0)) + 1;
      if (pid) nextCounts[pid] = updatedCount;
      return {
        ...prev,
        strikes: prev.strikes < 2 ? prev.strikes + 1 : 2,
        pitchCount: updatedCount,
        pitcherPitchCounts: nextCounts,
        gameHistoryStack: [...prev.gameHistoryStack, createSnapshot(prev)],
      };
    });
    showToast(
      atTwoStrikes ? '파울 (2스트라이크 유지 · 투구수 +1)' : '파울 (스트라이크 +1 · 투구수 +1)',
      'amber'
    );
  };

  const handleResetCount = () => {
    setState((prev) => ({
      ...prev,
      balls: 0,
      strikes: 0,
      gameHistoryStack: [...prev.gameHistoryStack, createSnapshot(prev)],
    }));
    showToast('볼카운트가 0-0으로 초기화되었습니다', 'slate');
  };

  // Wild Pitch (폭투): advance all runners on base by exactly 1 base (3rd scores) without affecting outs/batter/SB
  const handleWildPitch = () => {
    if (!state.bases.first && !state.bases.second && !state.bases.third) {
      showToast('루상에 진루할 주자가 없습니다.', 'amber');
      return;
    }
    const willScore = Boolean(state.bases.third);
    setState((prev) => {
      if (!prev.bases.first && !prev.bases.second && !prev.bases.third) return prev;
      const snap = createSnapshot(prev);
      const playersCopy = JSON.parse(JSON.stringify(prev.players));
      const pIdxMap = {};
      playersCopy.forEach((p, i) => {
        pIdxMap[p.id] = i;
      });
      const bKey = prev.zoneMode === 'strikezone' ? 'szBatterRaw' : 'batterRaw';
      const pKey = prev.zoneMode === 'strikezone' ? 'szPitcherRaw' : 'pitcherRaw';

      const prevFirst = prev.bases.first ? { ...prev.bases.first } : null;
      const prevSecond = prev.bases.second ? { ...prev.bases.second } : null;
      const prevThird = prev.bases.third ? { ...prev.bases.third } : null;

      const nextBases = {
        first: null,
        second: prevFirst,
        third: prevSecond,
      };

      let nextAway = prev.awayScore;
      let nextHome = prev.homeScore;
      const nextPitcherGameRuns = JSON.parse(JSON.stringify(prev.pitcherGameRuns));
      const newRe24Runs = [];
      const newDecisionEvs = [];
      const regInnings = prev.regulationInnings === 7 ? 7 : 5;
      let scoredRuns = 0;

      if (prevThird) {
        scoredRuns = 1;
        const isEarned = !prevThird.reachedOnError && prev.virtualOuts < 3;
        if (prev.isBottom) nextHome += 1;
        else nextAway += 1;
        if (prevThird.playerId && pIdxMap[prevThird.playerId] !== undefined) {
          playersCopy[pIdxMap[prevThird.playerId]][bKey].runs += 1;
        }
        const respId = prevThird.responsiblePitcherId || activePitcher?.id;
        if (respId && pIdxMap[respId] !== undefined) {
          playersCopy[pIdxMap[respId]][pKey].runsAllowed += 1;
          if (isEarned) playersCopy[pIdxMap[respId]][pKey].earnedRuns += 1;
          if (!nextPitcherGameRuns[respId]) nextPitcherGameRuns[respId] = { runs: 0, earned: 0 };
          nextPitcherGameRuns[respId].runs += 1;
          if (isEarned) nextPitcherGameRuns[respId].earned += 1;
        }
        newRe24Runs.push({
          type: 'RUN_SCORED',
          runnerResponsiblePitcherId: respId,
          activePitcherId: activePitcher?.id || null,
          activePitcherName: activePitcher?.name || '투수',
        });
        newDecisionEvs.push({
          type: 'RUN',
          scoringTeam: prev.isBottom ? 'home' : 'away',
          responsiblePitcherId: respId,
          inning: prev.inning,
          isBottom: prev.isBottom,
          isWalkOff: prev.inning >= regInnings && prev.isBottom && nextHome > nextAway,
        });
      }

      const recomputedPlayers = applyAutoTiers(playersCopy.map(computeDerivedStats));
      const movedDesc = [
        prevThird ? '3루→홈(득점)' : null,
        prevSecond ? '2루→3루' : null,
        prevFirst ? '1루→2루' : null,
      ]
        .filter(Boolean)
        .join(', ');

      const newLog = {
        id: `log_wp_${Date.now()}`,
        inning: prev.inning,
        isBottom: prev.isBottom,
        batterId: currentBatter?.id || prevThird?.playerId || prevSecond?.playerId || prevFirst?.playerId || null,
        pitcherId: activePitcher?.id || null,
        result: '폭투',
        rbi: 0,
        runsScored: scoredRuns,
        earnedRuns: 0,
        note: `폭투 진루 (${movedDesc})`,
        timestamp: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
        type: 'play',
      };
      const updatedTimeline = [newLog, ...prev.gameTimeline];
      const combinedDecisionEvents = [...(prev.decisionEvents || []), ...newDecisionEvs];

      if (scoredRuns > 0 && prev.inning >= regInnings && prev.isBottom && nextHome > nextAway) {
        return buildGameEndResetState(
          { ...prev, gameTimeline: updatedTimeline, decisionEvents: combinedDecisionEvents },
          recomputedPlayers,
          '끝내기',
          nextAway,
          nextHome
        );
      }

      return {
        ...prev,
        players: recomputedPlayers,
        bases: nextBases,
        awayScore: nextAway,
        homeScore: nextHome,
        inningScores: (() => {
          const copy = {
            away: { ...(prev.inningScores?.away || {}) },
            home: { ...(prev.inningScores?.home || {}) },
          };
          if (scoredRuns > 0) {
            const side = prev.isBottom ? 'home' : 'away';
            copy[side][prev.inning] = (copy[side][prev.inning] || 0) + scoredRuns;
          }
          return copy;
        })(),
        pitcherGameRuns: nextPitcherGameRuns,
        gameTimeline: updatedTimeline,
        re24Events: [...(prev.re24Events || []), ...newRe24Runs],
        decisionEvents: combinedDecisionEvents,
        gameHistoryStack: [...prev.gameHistoryStack, snap],
      };
    });
    setBaseActionMode(null);
    showToast(
      willScore ? '폭투! 주자 전원 1루씩 진루 (1득점 반영)' : '폭투! 주자 전원 1루씩 진루',
      'emerald'
    );
  };

  // Skip current batter (조퇴/부상/자리비움 시 아웃 없이 다음 타자로 이동)
  const handleSkipBatter = () => {
    if (!activeLineup || activeLineup.length < 2) {
      showToast('건너뛸 다음 타자가 없습니다.', 'amber');
      return;
    }
    const skippedName = currentBatter?.name || `${(activeBatterIdx % activeLineup.length) + 1}번 타자`;
    setState((prev) => {
      const snap = createSnapshot(prev);
      const nextOurIdx = prev.isBottom
        ? prev.ourBatterIndex
        : advanceBatterIndex(prev.ourLineup, prev.ourBatterIndex);
      const nextOppIdx = prev.isBottom
        ? advanceBatterIndex(prev.opponentLineup, prev.oppBatterIndex)
        : prev.oppBatterIndex;
      const skipLog = {
        id: `log_skip_${Date.now()}`,
        inning: prev.inning,
        isBottom: prev.isBottom,
        batterId: currentBatter?.id || null,
        pitcherId: activePitcher?.id || null,
        result: '타석 스킵',
        rbi: 0,
        runsScored: 0,
        earnedRuns: 0,
        note: `${skippedName} 타석 스킵 (조퇴·부상 등)`,
        timestamp: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
        type: 'info',
      };
      return {
        ...prev,
        ourBatterIndex: nextOurIdx,
        oppBatterIndex: nextOppIdx,
        balls: 0,
        strikes: 0,
        pitchCount: 0,
        gameTimeline: [skipLog, ...prev.gameTimeline],
        gameHistoryStack: [...prev.gameHistoryStack, snap],
      };
    });
    showToast(`${skippedName} 타석 스킵 → 다음 타자로 이동`, 'amber');
  };

  // Toggle base runner or execute active baseActionMode (도루 / 도루 저지 / 견제사)
  const handleToggleBase = (baseKey) => {
    const baseLabelMap = { first: '1루', second: '2루', third: '3루' };

    if (baseActionMode === 'steal') {
      const runner = state.bases[baseKey];
      if (!runner) {
        showToast(`${baseLabelMap[baseKey]}에 주자가 없습니다. 주자가 있는 베이스를 선택하세요.`, 'amber');
        return;
      }
      setState((prev) => {
        const snap = createSnapshot(prev);
        const playersCopy = JSON.parse(JSON.stringify(prev.players));
        const pIdxMap = {};
        playersCopy.forEach((p, i) => {
          pIdxMap[p.id] = i;
        });

        const nextBases = {
          first: prev.bases.first ? { ...prev.bases.first } : null,
          second: prev.bases.second ? { ...prev.bases.second } : null,
          third: prev.bases.third ? { ...prev.bases.third } : null,
        };
        const bKey = prev.zoneMode === 'strikezone' ? 'szBatterRaw' : 'batterRaw';
        const pKey = prev.zoneMode === 'strikezone' ? 'szPitcherRaw' : 'pitcherRaw';
        const movingRunner = nextBases[baseKey];
        if (!movingRunner) return prev;

        if (movingRunner.playerId && pIdxMap[movingRunner.playerId] !== undefined) {
          playersCopy[pIdxMap[movingRunner.playerId]][bKey].sb += 1;
        }

        let nextAway = prev.awayScore;
        let nextHome = prev.homeScore;
        const nextPitcherGameRuns = JSON.parse(JSON.stringify(prev.pitcherGameRuns));
        const newRe24Runs = [];
        const newDecisionEvs = [];
        let noteText = '';

        if (baseKey === 'first') {
          nextBases.first = null;
          if (nextBases.second && !nextBases.third) {
            nextBases.third = nextBases.second;
          }
          nextBases.second = movingRunner;
          noteText = '1루 → 2루 도루 성공';
        } else if (baseKey === 'second') {
          nextBases.second = null;
          nextBases.third = movingRunner;
          noteText = '2루 → 3루 도루 성공';
        } else if (baseKey === 'third') {
          nextBases.third = null;
          const isEarned = !movingRunner.reachedOnError && prev.virtualOuts < 3;
          if (prev.isBottom) nextHome += 1;
          else nextAway += 1;
          if (movingRunner.playerId && pIdxMap[movingRunner.playerId] !== undefined) {
            playersCopy[pIdxMap[movingRunner.playerId]][bKey].runs += 1;
          }
          const respId = movingRunner.responsiblePitcherId || activePitcher?.id;
          if (respId && pIdxMap[respId] !== undefined) {
            playersCopy[pIdxMap[respId]][pKey].runsAllowed += 1;
            if (isEarned) playersCopy[pIdxMap[respId]][pKey].earnedRuns += 1;
            if (!nextPitcherGameRuns[respId]) nextPitcherGameRuns[respId] = { runs: 0, earned: 0 };
            nextPitcherGameRuns[respId].runs += 1;
            if (isEarned) nextPitcherGameRuns[respId].earned += 1;
          }
          newRe24Runs.push({
            type: 'RUN_SCORED',
            runnerResponsiblePitcherId: respId,
            activePitcherId: activePitcher?.id || null,
            activePitcherName: activePitcher?.name || '투수',
          });
          newDecisionEvs.push({
            type: 'RUN',
            scoringTeam: prev.isBottom ? 'home' : 'away',
            responsiblePitcherId: respId,
            inning: prev.inning,
            isBottom: prev.isBottom,
            isWalkOff: prev.inning >= (prev.regulationInnings === 7 ? 7 : 5) && prev.isBottom && nextHome > nextAway,
          });
          noteText = '3루 → 홈스틸 성공! (1득점)';
        }

        const recomputedPlayers = applyAutoTiers(playersCopy.map(computeDerivedStats));
        const newLog = {
          id: `log_sb_${Date.now()}`,
          inning: prev.inning,
          isBottom: prev.isBottom,
          batterId: movingRunner.playerId,
          pitcherId: activePitcher?.id || null,
          result: '도루',
          rbi: 0,
          runsScored: baseKey === 'third' ? 1 : 0,
          earnedRuns: 0,
          note: noteText,
          timestamp: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
          type: 'play',
        };
        const updatedTimeline = [newLog, ...prev.gameTimeline];
        const combinedDecisionEvents = [...(prev.decisionEvents || []), ...newDecisionEvs];

        if (prev.inning >= (prev.regulationInnings === 7 ? 7 : 5) && prev.isBottom && nextHome > nextAway) {
          return buildGameEndResetState(
            { ...prev, gameTimeline: updatedTimeline, decisionEvents: combinedDecisionEvents },
            recomputedPlayers,
            '끝내기',
            nextAway,
            nextHome
          );
        }

        return {
          ...prev,
          players: recomputedPlayers,
          bases: nextBases,
          awayScore: nextAway,
          homeScore: nextHome,
          inningScores: (() => {
            const copy = {
              away: { ...(prev.inningScores?.away || {}) },
              home: { ...(prev.inningScores?.home || {}) },
            };
            if (baseKey === 'third') {
              const side = prev.isBottom ? 'home' : 'away';
              copy[side][prev.inning] = (copy[side][prev.inning] || 0) + 1;
            }
            return copy;
          })(),
          pitcherGameRuns: nextPitcherGameRuns,
          gameTimeline: updatedTimeline,
          re24Events: [...(prev.re24Events || []), ...newRe24Runs],
          decisionEvents: combinedDecisionEvents,
          gameHistoryStack: [...prev.gameHistoryStack, snap],
        };
      });
      setBaseActionMode(null);
      showToast(
        baseKey === 'third'
          ? '홈스틸 성공! 1득점 반영됨'
          : `${baseLabelMap[baseKey]} 주자 도루 성공! 한 베이스 진루`,
        'emerald'
      );
      return;
    }

    if (baseActionMode === 'pickoff' || baseActionMode === 'caught_stealing') {
      const runner = state.bases[baseKey];
      const actionLabel = baseActionMode === 'pickoff' ? '견제사' : '도루 저지';
      if (!runner) {
        showToast(`${baseLabelMap[baseKey]}에 주자가 없습니다. 주자가 있는 베이스를 선택하세요.`, 'amber');
        return;
      }
      setState((prev) => {
        const snap = createSnapshot(prev);
        const playersCopy = JSON.parse(JSON.stringify(prev.players));
        const pIdxMap = {};
        playersCopy.forEach((p, i) => {
          pIdxMap[p.id] = i;
        });

        const nextBases = { ...prev.bases, [baseKey]: null };
        const nextOuts = prev.outs + 1;
        const pKey = prev.zoneMode === 'strikezone' ? 'szPitcherRaw' : 'pitcherRaw';
        const nextVirtualOuts = prev.virtualOuts + 1;

        if (activePitcher && pIdxMap[activePitcher.id] !== undefined) {
          playersCopy[pIdxMap[activePitcher.id]][pKey].pitchingOuts += 1;
        }
        const recomputedPlayers = applyAutoTiers(playersCopy.map(computeDerivedStats));

        const newLog = {
          id: `log_out_${Date.now()}`,
          inning: prev.inning,
          isBottom: prev.isBottom,
          batterId: runner.playerId,
          pitcherId: activePitcher?.id || null,
          result: actionLabel,
          rbi: 0,
          runsScored: 0,
          earnedRuns: 0,
          note: `${baseLabelMap[baseKey]} 주자 ${actionLabel} (아웃 +1)`,
          timestamp: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
          type: 'play',
        };
        const updatedTimeline = [newLog, ...prev.gameTimeline];
        const combinedDecisionEvents = [
          ...(prev.decisionEvents || []),
          ...(activePitcher
            ? [
                {
                  type: 'OUT',
                  defendingTeam: prev.isBottom ? 'away' : 'home',
                  pitcherId: activePitcher.id,
                  outsCount: 1,
                  isStrikeout: false,
                },
              ]
            : []),
        ];

        const intermediate = {
          ...prev,
          players: recomputedPlayers,
          outs: nextOuts,
          virtualOuts: nextVirtualOuts,
          bases: nextBases,
          gameTimeline: updatedTimeline,
          decisionEvents: combinedDecisionEvents,
          gameHistoryStack: [...prev.gameHistoryStack, snap],
        };

        if (nextOuts >= 3) {
          const afterSwitch = performHalfInningSwitch(
            intermediate,
            recomputedPlayers,
            `${actionLabel} 3아웃! 공수 교대됩니다.`
          );
          return {
            ...afterSwitch,
            gameHistoryStack: afterSwitch.gameHistoryStack.length === 0 ? [] : intermediate.gameHistoryStack,
          };
        }
        return intermediate;
      });
      setBaseActionMode(null);
      showToast(`${baseLabelMap[baseKey]} 주자 ${actionLabel} 처리됨 (아웃 +1)`, 'rose');
      return;
    }

    // Default manual toggle
    setState((prev) => {
      const snap = createSnapshot(prev);
      const nextBases = { ...prev.bases };
      if (nextBases[baseKey]) {
        nextBases[baseKey] = null;
      } else {
        const fallbackRunnerId = currentBatter?.id || prev.players[0]?.id || null;
        nextBases[baseKey] = {
          playerId: fallbackRunnerId,
          responsiblePitcherId: activePitcher?.id || null,
          reachedOnError: false,
        };
      }
      return {
        ...prev,
        bases: nextBases,
        gameHistoryStack: [...prev.gameHistoryStack, snap],
      };
    });
    notifyOfflineSave();
  };

  // Pitching change (preserves existing base runners' responsiblePitcherId!)
  const handleSelectNewPitcher = (pitcherId) => {
    const chosen = playerMap[pitcherId];
    if (!chosen) return;
    setState((prev) => {
      const snap = createSnapshot(prev);
      const newLog = {
        id: `log_pc_${Date.now()}`,
        inning: prev.inning,
        isBottom: prev.isBottom,
        batterId: null,
        pitcherId,
        result: '투수 교체',
        rbi: 0,
        runsScored: 0,
        earnedRuns: 0,
        note: `${chosen.name} (#${chosen.jerseyNumber}) 구원 등판 (기존 주자 책임투수 유지)`,
        timestamp: `${prev.inning}회${prev.isBottom ? '말' : '초'}`,
        type: 'pitching_change',
      };
      return {
        ...prev,
        activePitcherId: pitcherId,
        ourCurrentPitcherId: prev.isBottom ? pitcherId : prev.ourCurrentPitcherId,
        oppCurrentPitcherId: !prev.isBottom ? pitcherId : prev.oppCurrentPitcherId,
        pitchCount: prev.pitcherPitchCounts?.[pitcherId] ?? 0,
        inningWalks: 0,
        gameTimeline: [newLog, ...prev.gameTimeline],
        re24Events: [
          ...(prev.re24Events || []),
          {
            type: 'PITCHING_CHANGE',
            newPitcherId: pitcherId,
            newPitcherName: chosen.name,
            outs: prev.outs,
            bases: JSON.parse(JSON.stringify(prev.bases)),
          },
        ],
        decisionEvents: [
          ...(prev.decisionEvents || []),
          {
            type: 'PITCHER_ENTER',
            defendingTeam: prev.isBottom ? 'away' : 'home',
            pitcherId,
            pitcherName: chosen.name,
            inning: prev.inning,
            runnersOnBase: [prev.bases.first, prev.bases.second, prev.bases.third].filter(Boolean).length,
          },
        ],
        gameHistoryStack: [...prev.gameHistoryStack, snap],
      };
    });
    setShowPitcherModal(false);
    const nextPCount = state.pitcherPitchCounts?.[pitcherId] ?? 0;
    showToast(`${chosen.name} 투수로 교체 완료! (현재 투구수 ${nextPCount}구)`, 'emerald');
  };

  // Reset current game (keeps career stats)
  const handleConfirmResetGame = () => {
    setState((prev) => {
      const firstOppPitcher =
        prev.players.find((p) => p.id === prev.oppDedicatedPitcherId)?.id ||
        prev.players.find((p) => p.team === 'opponent' && p.pitcherEligible)?.id ||
        prev.players.find((p) => p.team === 'opponent')?.id ||
        '';
      const firstOurPitcher =
        prev.players.find((p) => p.id === prev.ourDedicatedPitcherId)?.id ||
        prev.players.find((p) => p.team === 'our' && p.pitcherEligible)?.id ||
        prev.players.find((p) => p.team === 'our')?.id ||
        '';
      return {
        ...prev,
        inning: 1,
        isBottom: false,
        outs: 0,
        balls: 0,
        strikes: 0,
        bases: { first: null, second: null, third: null },
        awayScore: 0,
        homeScore: 0,
        inningScores: { away: {}, home: {} },
        teamHits: { away: 0, home: 0 },
        teamErrors: { away: 0, home: 0 },
        teamWalks: { away: 0, home: 0 },
        activePitcherId: firstOppPitcher,
        ourCurrentPitcherId: firstOurPitcher,
        oppCurrentPitcherId: firstOppPitcher,
        ourBatterIndex: 0,
        oppBatterIndex: 0,
        pitchCount: 0,
        pitcherPitchCounts: {},
        inningWalks: 0,
        virtualOuts: 0,
        pitcherGameRuns: {},
        gameTimeline: [],
        softWarnings: [],
        gameHistoryStack: [],
        preGamePlayerStats: capturePreGameStatsSnapshot(prev.players),
      };
    });
    setShowResetGameModal(false);
    showToast('현재 경기가 초기화되었습니다 (선수 누적 기록 유지)', 'amber');
  };

  // Manual Cold Game (기록 인정 — 선발 승리 요건 1이닝 완화 적용)
  const handleManualColdGame = () => {
    setState((prev) =>
      buildGameEndResetState(
        prev,
        prev.players,
        '콜드게임 종료',
        prev.awayScore,
        prev.homeScore,
        { isColdGame: true }
      )
    );
    setShowColdGameModal(false);
    showToast('콜드게임으로 경기가 종료되고 기록이 반영되었습니다', 'emerald');
  };

  // Manual No-Game (기록 미인정 — 이번 경기 누적 스탯 롤백, 선수 명단/사진 유지)
  const handleManualNoGame = () => {
    setState((prev) => {
      const preSnap = prev.preGamePlayerStats;
      const restoredPlayers =
        preSnap && Object.keys(preSnap).length > 0
          ? prev.players.map((p) => {
              const saved = preSnap[p.id];
              if (!saved) {
                return computeDerivedStats({
                  ...p,
                  batterRaw: createEmptyBatterRaw(),
                  pitcherRaw: createEmptyPitcherRaw(),
                  szBatterRaw: createEmptyBatterRaw(),
                  szPitcherRaw: createEmptyPitcherRaw(),
                });
              }
              return computeDerivedStats({
                ...p,
                batterRaw: { ...saved.batterRaw },
                pitcherRaw: { ...saved.pitcherRaw },
                szBatterRaw: { ...saved.szBatterRaw },
                szPitcherRaw: { ...saved.szPitcherRaw },
              });
            })
          : prev.players;

      const firstOppPitcher =
        restoredPlayers.find((p) => p.id === prev.oppDedicatedPitcherId)?.id ||
        restoredPlayers.find((p) => p.team === 'opponent' && p.pitcherEligible)?.id ||
        restoredPlayers.find((p) => p.team === 'opponent')?.id ||
        '';
      const firstOurPitcher =
        restoredPlayers.find((p) => p.id === prev.ourDedicatedPitcherId)?.id ||
        restoredPlayers.find((p) => p.team === 'our' && p.pitcherEligible)?.id ||
        restoredPlayers.find((p) => p.team === 'our')?.id ||
        '';

      return {
        ...prev,
        players: restoredPlayers,
        preGamePlayerStats: capturePreGameStatsSnapshot(restoredPlayers),
        inning: 1,
        isBottom: false,
        outs: 0,
        balls: 0,
        strikes: 0,
        bases: { first: null, second: null, third: null },
        awayScore: 0,
        homeScore: 0,
        inningScores: { away: {}, home: {} },
        teamHits: { away: 0, home: 0 },
        teamErrors: { away: 0, home: 0 },
        teamWalks: { away: 0, home: 0 },
        activePitcherId: firstOppPitcher,
        ourCurrentPitcherId: firstOurPitcher,
        oppCurrentPitcherId: firstOppPitcher,
        ourBatterIndex: 0,
        oppBatterIndex: 0,
        pitchCount: 0,
        pitcherPitchCounts: {},
        inningWalks: 0,
        virtualOuts: 0,
        pitcherGameRuns: {},
        gameTimeline: [],
        softWarnings: [],
        gameHistoryStack: [],
        re24Events: [
          {
            type: 'INNING_START',
            pitcherId: firstOppPitcher,
            pitcherName: restoredPlayers.find((x) => x.id === firstOppPitcher)?.name || '투수',
          },
        ],
        decisionEvents: [
          {
            type: 'PITCHER_ENTER',
            defendingTeam: 'home',
            pitcherId: firstOppPitcher,
            pitcherName: restoredPlayers.find((x) => x.id === firstOppPitcher)?.name || '투수',
            inning: 1,
          },
          {
            type: 'PITCHER_ENTER',
            defendingTeam: 'away',
            pitcherId: firstOurPitcher,
            pitcherName: restoredPlayers.find((x) => x.id === firstOurPitcher)?.name || '투수',
            inning: 1,
          },
        ],
      };
    });
    setShowColdGameModal(false);
    showToast('노게임 처리되었습니다 (이번 경기 기록이 취소되었습니다)', 'amber');
  };

  // Season Stats Only Reset (keeps all added players, photos, names, jersey numbers, positions, throwsBats, tiers; resets all stats & completed games to 0 and team to unassigned)
  const handleResetSeasonStatsOnly = () => {
    if (authRequired && !isAdminUnlocked) {
      showToast('읽기 전용 상태입니다. 상단 [잠김] 버튼으로 관리자 인증 후 초기화하세요.', 'amber');
      return;
    }
    setState((prev) => {
      const zeroedPlayers = prev.players.map((p) =>
        computeDerivedStats({
          ...p,
          team: 'unassigned',
          autoTierActive: false,
          autoTierScore: null,
          autoTierBreakdown: null,
          batterRaw: createEmptyBatterRaw(),
          pitcherRaw: createEmptyPitcherRaw(),
          szBatterRaw: createEmptyBatterRaw(),
          szPitcherRaw: createEmptyPitcherRaw(),
        })
      );
      const firstOppPitcher = zeroedPlayers[1]?.id || zeroedPlayers[0]?.id || '';
      const firstOurPitcher = zeroedPlayers[0]?.id || '';
      return {
        ...prev,
        players: zeroedPlayers,
        preGamePlayerStats: capturePreGameStatsSnapshot(zeroedPlayers),
        completedGames: [],
        inning: 1,
        isBottom: false,
        outs: 0,
        balls: 0,
        strikes: 0,
        bases: { first: null, second: null, third: null },
        awayScore: 0,
        homeScore: 0,
        inningScores: { away: {}, home: {} },
        teamHits: { away: 0, home: 0 },
        teamErrors: { away: 0, home: 0 },
        teamWalks: { away: 0, home: 0 },
        activePitcherId: firstOppPitcher,
        ourCurrentPitcherId: firstOurPitcher,
        oppCurrentPitcherId: firstOppPitcher,
        ourBatterIndex: 0,
        oppBatterIndex: 0,
        pitchCount: 0,
        pitcherPitchCounts: {},
        inningWalks: 0,
        virtualOuts: 0,
        pitcherGameRuns: {},
        gameTimeline: [],
        softWarnings: [],
        gameHistoryStack: [],
        re24Events: [
          {
            type: 'INNING_START',
            pitcherId: firstOppPitcher,
            pitcherName: zeroedPlayers.find((x) => x.id === firstOppPitcher)?.name || '투수',
          },
        ],
        decisionEvents: [
          {
            type: 'PITCHER_ENTER',
            defendingTeam: 'home',
            pitcherId: firstOppPitcher,
            pitcherName: zeroedPlayers.find((x) => x.id === firstOppPitcher)?.name || '투수',
            inning: 1,
          },
          {
            type: 'PITCHER_ENTER',
            defendingTeam: 'away',
            pitcherId: firstOurPitcher,
            pitcherName: zeroedPlayers.find((x) => x.id === firstOurPitcher)?.name || '투수',
            inning: 1,
          },
        ],
      };
    });
    setShowSeasonStatsResetModal(false);
    showToast('선수 명단·사진은 유지하고 모든 시즌 기록을 초기화했습니다', 'amber');
  };

  // Start a new game with selected inning format (5 innings w/ max 7 extra OR 7 innings w/ no extra)
  const handleStartConfiguredGame = (regInningsChoice, zoneModeChoice = 'catcher') => {
    const regInnings = regInningsChoice === 7 ? 7 : 5;
    const maxInnings = 7;
    const nextZoneMode = zoneModeChoice === 'strikezone' ? 'strikezone' : 'catcher';

    if (startGameFromAi && aiResult) {
      handleApplyAiTeamsToGame(regInnings, nextZoneMode);
      setShowStartGameModal(false);
      setStartGameFromAi(false);
      return;
    }

    setState((prev) => {
      const firstOppPitcher =
        prev.players.find((p) => p.id === prev.oppDedicatedPitcherId)?.id ||
        prev.players.find((p) => p.team === 'opponent' && p.pitcherEligible)?.id ||
        prev.players.find((p) => p.team === 'opponent')?.id ||
        prev.oppCurrentPitcherId ||
        prev.players[1]?.id ||
        '';
      const firstOurPitcher =
        prev.players.find((p) => p.id === prev.ourDedicatedPitcherId)?.id ||
        prev.players.find((p) => p.team === 'our' && p.pitcherEligible)?.id ||
        prev.players.find((p) => p.team === 'our')?.id ||
        prev.ourCurrentPitcherId ||
        prev.players[0]?.id ||
        '';
      return {
        ...prev,
        regulationInnings: regInnings,
        maxExtraInnings: maxInnings,
        zoneMode: nextZoneMode,
        gameStarted: true,
        inning: 1,
        isBottom: false,
        outs: 0,
        balls: 0,
        strikes: 0,
        bases: { first: null, second: null, third: null },
        awayScore: 0,
        homeScore: 0,
        inningScores: { away: {}, home: {} },
        teamHits: { away: 0, home: 0 },
        teamErrors: { away: 0, home: 0 },
        teamWalks: { away: 0, home: 0 },
        activePitcherId: firstOppPitcher,
        ourCurrentPitcherId: firstOurPitcher,
        oppCurrentPitcherId: firstOppPitcher,
        ourBatterIndex: 0,
        oppBatterIndex: 0,
        pitchCount: 0,
        pitcherPitchCounts: {},
        inningWalks: 0,
        virtualOuts: 0,
        pitcherGameRuns: {},
        gameTimeline: [],
        softWarnings: [],
        gameHistoryStack: [],
        preGamePlayerStats: capturePreGameStatsSnapshot(prev.players),
        re24Events: [
          {
            type: 'INNING_START',
            pitcherId: firstOppPitcher,
            pitcherName: prev.players.find((x) => x.id === firstOppPitcher)?.name || '투수',
          },
        ],
        decisionEvents: [
          {
            type: 'PITCHER_ENTER',
            defendingTeam: 'home',
            pitcherId: firstOppPitcher,
            pitcherName: prev.players.find((x) => x.id === firstOppPitcher)?.name || '투수',
            inning: 1,
          },
          {
            type: 'PITCHER_ENTER',
            defendingTeam: 'away',
            pitcherId: firstOurPitcher,
            pitcherName: prev.players.find((x) => x.id === firstOurPitcher)?.name || '투수',
            inning: 1,
          },
        ],
      };
    });
    setShowStartGameModal(false);
    setStartGameFromAi(false);
    const modeLabel = nextZoneMode === 'strikezone' ? 'S존 기구' : '포수 경기';
    showToast(
      regInnings === 5
        ? `[${modeLabel}] 정규 5이닝 (연장 최대 7회) 경기가 시작되었습니다!`
        : `[${modeLabel}] 정규 7이닝 (연장 없음) 경기가 시작되었습니다!`,
      nextZoneMode === 'strikezone' ? 'amber' : 'emerald'
    );
  };

  // Reset entire DB to initial sample data
  const handleConfirmResetDb = () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setState(createInitialState());
    setShowResetDbModal(false);
    showToast('모든 선수 기록 및 경기가 0으로 초기화되었습니다', 'emerald');
  };

  // JSON Backup & Restore helpers
  const buildBackupPayload = () =>
    JSON.stringify(
      {
        version: 'amateur_baseball_backup_v1',
        appVersion: APP_VERSION,
        exportedAt: new Date().toISOString(),
        data: {
          ...state,
          gameHistoryStack: [],
        },
      },
      null,
      2
    );

  const handleDownloadJsonBackup = () => {
    try {
      const jsonStr = buildBackupPayload();
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date();
      const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
        d.getDate()
      ).padStart(2, '0')}`;
      a.href = url;
      a.download = `statlog_backup_${ymd}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('JSON 백업 파일이 다운로드되었습니다!', 'emerald');
    } catch {
      showToast('파일 다운로드에 실패했습니다. 아래 백업 코드 복사를 이용해 주세요.', 'rose');
    }
  };

  const handleCopyJsonBackup = () => {
    const jsonStr = buildBackupPayload();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(jsonStr);
      } else {
        const ta = document.createElement('textarea');
        ta.value = jsonStr;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast('백업 JSON 코드가 클립보드에 복사되었습니다 (카톡/메모장에 보관하세요)', 'emerald');
    } catch {
      showToast('복사에 실패했습니다', 'rose');
    }
  };

  const applyRestoredJsonString = (rawText) => {
    try {
      const parsed = JSON.parse(rawText);
      const payload = parsed?.data && Array.isArray(parsed.data.players) ? parsed.data : parsed;
      if (!payload || !Array.isArray(payload.players)) {
        showToast('올바른 야구 DB 백업 JSON 형식이 아닙니다', 'rose');
        return;
      }
      const restored = {
        ...createInitialState(),
        ...payload,
        softWarnings: Array.isArray(payload.softWarnings) ? payload.softWarnings : [],
        inningScores: payload.inningScores || { away: {}, home: {} },
        teamHits: payload.teamHits || { away: 0, home: 0 },
        teamErrors: payload.teamErrors || { away: 0, home: 0 },
        players: applyAutoTiers(payload.players.map(computeDerivedStats)),
      };
      setState(restored);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(restored));
      } catch {
        // ignore
      }
      setRestoreJsonText('');
      setShowBackupModal(false);
      showToast(`백업 복원 완료! 선수 ${restored.players.length}명 및 기록이 복구되었습니다`, 'emerald');
    } catch {
      showToast('JSON 해석 오류: 백업 파일 또는 전체 코드를 확인해 주세요', 'rose');
    }
  };

  const handleUploadJsonBackupFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        applyRestoredJsonString(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  // Permanent Player Deletion (purges career stats, timeline logs, lineup slots, pitcher slots)
  const handlePermanentDeletePlayer = (playerId) => {
    const target = playerMap[playerId];
    setState((prev) => {
      const remainingPlayers = prev.players.filter((p) => p.id !== playerId);
      const cleanLineup = (lineup) =>
        lineup
          .filter((slot) => slot.playerId !== playerId)
          .map((slot) => ({
            ...slot,
            originalPlayerId: slot.originalPlayerId === playerId ? null : slot.originalPlayerId,
          }));

      const nextOurLineup = cleanLineup(prev.ourLineup);
      const nextOppLineup = cleanLineup(prev.opponentLineup);

      const cleanBases = {
        first: prev.bases.first?.playerId === playerId ? null : prev.bases.first,
        second: prev.bases.second?.playerId === playerId ? null : prev.bases.second,
        third: prev.bases.third?.playerId === playerId ? null : prev.bases.third,
      };

      const nextTimeline = prev.gameTimeline.filter(
        (log) => log.batterId !== playerId && log.pitcherId !== playerId
      );

      const fallbackOurP =
        remainingPlayers.find((p) => p.team === 'our' && p.pitcherEligible)?.id ||
        remainingPlayers.find((p) => p.team === 'our')?.id ||
        '';
      const fallbackOppP =
        remainingPlayers.find((p) => p.team === 'opponent' && p.pitcherEligible)?.id ||
        remainingPlayers.find((p) => p.team === 'opponent')?.id ||
        '';

      const nextOurP = prev.ourCurrentPitcherId === playerId ? fallbackOurP : prev.ourCurrentPitcherId;
      const nextOppP = prev.oppCurrentPitcherId === playerId ? fallbackOppP : prev.oppCurrentPitcherId;
      const nextActiveP =
        prev.activePitcherId === playerId ? (prev.isBottom ? nextOurP : nextOppP) : prev.activePitcherId;

      return {
        ...prev,
        players: remainingPlayers,
        ourLineup: nextOurLineup.length ? nextOurLineup : [{ slotId: `our_${Date.now()}`, playerId: null, originalPlayerId: null }],
        opponentLineup: nextOppLineup.length ? nextOppLineup : [{ slotId: `opp_${Date.now()}`, playerId: null, originalPlayerId: null }],
        ourDedicatedPitcherId: prev.ourDedicatedPitcherId === playerId ? fallbackOurP : prev.ourDedicatedPitcherId,
        oppDedicatedPitcherId: prev.oppDedicatedPitcherId === playerId ? fallbackOppP : prev.oppDedicatedPitcherId,
        ourCurrentPitcherId: nextOurP,
        oppCurrentPitcherId: nextOppP,
        activePitcherId: nextActiveP,
        ourBatterIndex: Math.min(prev.ourBatterIndex, Math.max(0, nextOurLineup.length - 1)),
        oppBatterIndex: Math.min(prev.oppBatterIndex, Math.max(0, nextOppLineup.length - 1)),
        bases: cleanBases,
        gameTimeline: nextTimeline,
        gameHistoryStack: [],
      };
    });
    setDeletePlayerConfirm(null);
    setSlotDeleteTarget(null);
    showToast(`${target?.name || '선수'} 및 모든 기록이 영구 삭제되었습니다`, 'rose');
  };

  // Lineup Editor helpers
  const lineupKey = lineupModalTeam === 'our' ? 'ourLineup' : 'opponentLineup';
  const currentEditLineup = state[lineupKey];
  const teamRoster = state.players.filter((p) => p.team === lineupModalTeam);

  const handleMoveSlot = (idx, dir) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= currentEditLineup.length) return;
    setState((prev) => {
      const arr = [...prev[lineupKey]];
      const temp = arr[idx];
      arr[idx] = arr[targetIdx];
      arr[targetIdx] = temp;
      return { ...prev, [lineupKey]: arr };
    });
  };

  const handleAssignSlotPlayer = (idx, newPlayerId) => {
    setState((prev) => {
      const arr = [...prev[lineupKey]];
      arr[idx] = { ...arr[idx], playerId: newPlayerId || null, originalPlayerId: null };
      return { ...prev, [lineupKey]: arr };
    });
  };

  const handleAddLineupSlot = () => {
    if (currentEditLineup.length >= 12) return;
    setState((prev) => ({
      ...prev,
      [lineupKey]: [
        ...prev[lineupKey],
        { slotId: `${lineupModalTeam}_${Date.now()}`, playerId: null, originalPlayerId: null },
      ],
    }));
  };

  const handleRemoveFromLineupOnly = (team, slotIndex) => {
    const key = team === 'our' ? 'ourLineup' : 'opponentLineup';
    setState((prev) => {
      const arr = prev[key].filter((_, i) => i !== slotIndex);
      return {
        ...prev,
        [key]: arr.length > 0 ? arr : [{ slotId: `${team}_${Date.now()}`, playerId: null, originalPlayerId: null }],
        ourBatterIndex: team === 'our' ? Math.min(prev.ourBatterIndex, Math.max(0, arr.length - 1)) : prev.ourBatterIndex,
        oppBatterIndex: team === 'opponent' ? Math.min(prev.oppBatterIndex, Math.max(0, arr.length - 1)) : prev.oppBatterIndex,
      };
    });
    setSlotDeleteTarget(null);
    showToast('라인업에서 제외되었습니다 (누적 기록 유지)', 'amber');
  };

  const handleQuickAddPlayerInLineup = (e) => {
    e.preventDefault();
    if (!quickAddForm.name.trim()) return;
    const newId = `p_${Date.now()}`;
    const newPlayer = makeZeroPlayer({
      id: newId,
      name: quickAddForm.name.trim(),
      jerseyNumber: quickAddForm.jerseyNumber || Math.floor(Math.random() * 89 + 10),
      position: quickAddForm.position,
      team: lineupModalTeam,
    });

    setState((prev) => {
      const arr = [...prev[lineupKey]];
      if (arr.length < 12) {
        arr.push({ slotId: `${lineupModalTeam}_${Date.now()}`, playerId: newId, originalPlayerId: null });
      } else {
        arr[arr.length - 1] = { ...arr[arr.length - 1], playerId: newId, originalPlayerId: null };
      }
      return {
        ...prev,
        players: [...prev.players, newPlayer],
        [lineupKey]: arr,
      };
    });
    setQuickAddForm({ name: '', jerseyNumber: '', position: 'LF' });
    setShowQuickAddInLineup(false);
    showToast(`${newPlayer.name} 등록 완료! 타순 맨 아래에 추가됨 (스탯 0 초기화)`, 'emerald');
  };

  const handleSaveInlinePlayerName = (playerId) => {
    const trimmed = editingSlotNameVal.trim();
    if (!trimmed) {
      setEditingSlotNameId(null);
      return;
    }
    setState((prev) => ({
      ...prev,
      players: prev.players.map((p) => (p.id === playerId ? { ...p, name: trimmed } : p)),
    }));
    setEditingSlotNameId(null);
    showToast('선수 이름이 수정되었습니다', 'emerald');
  };

  const handleCompletePinchHitter = (incomingPlayerId) => {
    if (pinchTargetSlotIdx === null) return;
    const incoming = playerMap[incomingPlayerId];
    if (!incoming) return;
    setState((prev) => {
      const arr = [...prev[lineupKey]];
      const slot = arr[pinchTargetSlotIdx];
      if (!slot) return prev;
      arr[pinchTargetSlotIdx] = {
        ...slot,
        originalPlayerId: slot.originalPlayerId || slot.playerId,
        playerId: incomingPlayerId,
      };
      return { ...prev, [lineupKey]: arr };
    });
    setPinchStep(0);
    setPinchTargetSlotIdx(null);
    showToast(`대타 ${incoming.name} 투입 완료!`, 'emerald');
  };

  // Tab 4: Add new player (Strict Zero-Stat Rule) + auto-compress avatars (160px JPEG ~10KB)
  const handlePhotoUploadFile = (file, onDone) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result;
      if (typeof rawDataUrl !== 'string') return;
      const img = new Image();
      img.onload = () => {
        try {
          const maxSize = 160;
          const canvas = document.createElement('canvas');
          canvas.width = maxSize;
          canvas.height = maxSize;
          const ctx = canvas.getContext('2d');
          // Center-crop to square
          const srcW = img.width;
          const srcH = img.height;
          const side = Math.min(srcW, srcH);
          const sx = (srcW - side) / 2;
          const sy = (srcH - side) / 2;
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, maxSize, maxSize);
          ctx.drawImage(img, sx, sy, side, side, 0, 0, maxSize, maxSize);
          const compressed = canvas.toDataURL('image/jpeg', 0.78);
          onDone(compressed);
        } catch {
          onDone(rawDataUrl);
        }
      };
      img.onerror = () => onDone(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleCreatePlayerTab4 = (e) => {
    e.preventDefault();
    if (!newPlayerForm.name.trim()) return;
    const newId = `p_${Date.now()}`;
    const created = makeZeroPlayer({
      id: newId,
      name: newPlayerForm.name.trim(),
      jerseyNumber: newPlayerForm.jerseyNumber || 0,
      position: newPlayerForm.position,
      throwsBats: newPlayerForm.throwsBats,
      tier: newPlayerForm.tier,
      team: 'unassigned',
      avatarUrl: newPlayerForm.avatarUrl,
    });
    setState((prev) => ({
      ...prev,
      players: [...prev.players, created],
    }));
    setNewPlayerForm({
      name: '',
      jerseyNumber: '',
      position: 'P',
      throwsBats: '우투우타',
      tier: 'B',
      team: 'unassigned',
      avatarUrl: null,
    });
    setRosterTeamFilter('all');
    setShowAddPlayerModal(false);
    showToast(`${created.name} 선수가 전체 목록에 등록되었습니다 (수정 버튼으로 소속 지정 가능)`, 'emerald');
  };

  const handleSaveEditRosterPlayer = (e) => {
    e.preventDefault();
    if (!editingRosterPlayer || !editRosterForm.name.trim()) return;
    setState((prev) => ({
      ...prev,
      players: prev.players.map((p) => {
        if (p.id !== editingRosterPlayer.id) return p;
        return computeDerivedStats({
          ...p,
          name: editRosterForm.name.trim(),
          jerseyNumber: Number(editRosterForm.jerseyNumber) || 0,
          position: editRosterForm.position,
          throwsBats: editRosterForm.throwsBats,
          tier: editRosterForm.tier,
          team: editRosterForm.team,
          pitcherEligible: editRosterForm.position === 'P' ? true : p.pitcherEligible,
        });
      }),
    }));
    setEditingRosterPlayer(null);
    showToast('선수 정보가 수정되었습니다', 'emerald');
  };

  // Single Player Record Reset (keeps profile photo, name, jerseyNumber, position, throwsBats, tier; resets stats to 0 and team to 'unassigned')
  const handleResetSinglePlayerStats = (playerId) => {
    const target = state.players.find((p) => p.id === playerId) || playerMap[playerId];
    if (!target) return;
    if (authRequired && !isAdminUnlocked) {
      showToast('읽기 전용 상태입니다. 상단 [잠김] 버튼으로 관리자 인증 후 초기화하세요.', 'amber');
      return;
    }

    setState((prev) => {
      const nextPlayers = prev.players.map((p) => {
        if (p.id !== playerId) return p;
        return computeDerivedStats({
          ...p,
          team: 'unassigned',
          batterRaw: {
            ab: 0,
            pa: 0,
            walks: 0,
            hbp: 0,
            sf: 0,
            singles: 0,
            doubles: 0,
            triples: 0,
            hr: 0,
            sb: 0,
            rbi: 0,
            runs: 0,
          },
          pitcherRaw: {
            pitchingOuts: 0,
            earnedRuns: 0,
            runsAllowed: 0,
            hitsAllowed: 0,
            battersFaced: 0,
            so: 0,
            bb: 0,
            wins: 0,
            losses: 0,
            holds: 0,
            saves: 0,
            oppTotalBases: 0,
          },
          szBatterRaw: createEmptyBatterRaw(),
          szPitcherRaw: createEmptyPitcherRaw(),
        });
      });

      const cleanLineup = (lineup) =>
        lineup
          .filter((slot) => slot.playerId !== playerId)
          .map((slot) => ({
            ...slot,
            originalPlayerId: slot.originalPlayerId === playerId ? null : slot.originalPlayerId,
          }));

      const nextOurLineup = cleanLineup(prev.ourLineup);
      const nextOppLineup = cleanLineup(prev.opponentLineup);

      const cleanBases = {
        first: prev.bases.first?.playerId === playerId ? null : prev.bases.first,
        second: prev.bases.second?.playerId === playerId ? null : prev.bases.second,
        third: prev.bases.third?.playerId === playerId ? null : prev.bases.third,
      };

      const nextTimeline = prev.gameTimeline.filter(
        (log) => log.batterId !== playerId && log.pitcherId !== playerId
      );

      const fallbackOurP =
        nextPlayers.find((p) => p.team === 'our' && p.pitcherEligible)?.id ||
        nextPlayers.find((p) => p.team === 'our')?.id ||
        '';
      const fallbackOppP =
        nextPlayers.find((p) => p.team === 'opponent' && p.pitcherEligible)?.id ||
        nextPlayers.find((p) => p.team === 'opponent')?.id ||
        '';

      const nextOurP = prev.ourCurrentPitcherId === playerId ? fallbackOurP : prev.ourCurrentPitcherId;
      const nextOppP = prev.oppCurrentPitcherId === playerId ? fallbackOppP : prev.oppCurrentPitcherId;
      const nextActiveP =
        prev.activePitcherId === playerId ? (prev.isBottom ? nextOurP : nextOppP) : prev.activePitcherId;

      const nextPitcherPitchCounts = { ...(prev.pitcherPitchCounts || {}) };
      if (playerId in nextPitcherPitchCounts) {
        delete nextPitcherPitchCounts[playerId];
      }

      return {
        ...prev,
        players: nextPlayers,
        ourLineup: nextOurLineup.length
          ? nextOurLineup
          : [{ slotId: `our_${Date.now()}`, playerId: null, originalPlayerId: null }],
        opponentLineup: nextOppLineup.length
          ? nextOppLineup
          : [{ slotId: `opp_${Date.now()}`, playerId: null, originalPlayerId: null }],
        ourDedicatedPitcherId:
          prev.ourDedicatedPitcherId === playerId ? fallbackOurP : prev.ourDedicatedPitcherId,
        oppDedicatedPitcherId:
          prev.oppDedicatedPitcherId === playerId ? fallbackOppP : prev.oppDedicatedPitcherId,
        ourCurrentPitcherId: nextOurP,
        oppCurrentPitcherId: nextOppP,
        activePitcherId: nextActiveP,
        ourBatterIndex: Math.min(prev.ourBatterIndex, Math.max(0, nextOurLineup.length - 1)),
        oppBatterIndex: Math.min(prev.oppBatterIndex, Math.max(0, nextOppLineup.length - 1)),
        pitcherPitchCounts: nextPitcherPitchCounts,
        bases: cleanBases,
        gameTimeline: nextTimeline,
        gameHistoryStack: [],
      };
    });

    setResetPlayerConfirm(null);
    setEditingRosterPlayer(null);
    showToast(`${target.name} 선수의 기록을 초기화하고 소속을 전체로 변경했습니다`, 'amber');
  };

  // Tab 2: Live RE24 Inherited Runner Summary
  const liveRe24Summary = useMemo(() => {
    const engine = new RE24InheritedRunnerEngine();
    return engine.evaluateEvents(state.re24Events || []);
  }, [state.re24Events]);

  // Compact Season 6-Title Leaders (타율왕, 출루왕, OPS왕, 평균자책점왕, 다승왕, 이닝왕) - separated by 포수 vs S존 기구
  const filteredCompletedGames = useMemo(
    () => (state.completedGames || []).filter((g) => (g.zoneMode || 'catcher') === statZoneFilter),
    [state.completedGames, statZoneFilter]
  );

  // Batter vs Pitcher Head-to-Head (투타 맞대결 전적) aggregated from completed games + active live game
  const headToHeadStats = useMemo(() => {
    const NON_PA_RESULTS = new Set(['도루', '도루 저지', '견제사', '폭투', '타석 스킵']);
    const pairMap = {}; // `${batterId}__${pitcherId}` -> stats + logs

    const ingestLogs = (logs, gameLabel) => {
      (logs || []).forEach((l) => {
        if (!l || !l.batterId || !l.pitcherId) return;
        const r = l.result;
        if (!r || NON_PA_RESULTS.has(r) || l.type === 'info') return;
        const key = `${l.batterId}__${l.pitcherId}`;
        if (!pairMap[key]) {
          pairMap[key] = {
            batterId: l.batterId,
            pitcherId: l.pitcherId,
            pa: 0,
            ab: 0,
            hits: 0,
            doubles: 0,
            triples: 0,
            hr: 0,
            rbi: 0,
            bb: 0,
            hbp: 0,
            so: 0,
            sf: 0,
            tb: 0,
            logs: [],
          };
        }
        const st = pairMap[key];
        st.pa += 1;
        if (r === '1루타') {
          st.ab += 1;
          st.hits += 1;
          st.tb += 1;
        } else if (r === '2루타') {
          st.ab += 1;
          st.hits += 1;
          st.doubles += 1;
          st.tb += 2;
        } else if (r === '3루타') {
          st.ab += 1;
          st.hits += 1;
          st.triples += 1;
          st.tb += 3;
        } else if (r === '홈런') {
          st.ab += 1;
          st.hits += 1;
          st.hr += 1;
          st.tb += 4;
        } else if (r === '삼진') {
          st.ab += 1;
          st.so += 1;
        } else if (['땅볼 아웃', '뜬공 아웃', '직선타', '병살타', '실책 출루'].includes(r)) {
          st.ab += 1;
        } else if (r === '볼넷') {
          st.bb += 1;
        } else if (r === '사구(몸맞는공)') {
          st.hbp += 1;
        } else if (r === '희생플라이') {
          st.sf += 1;
        }
        if (l.rbi > 0) st.rbi += l.rbi;
        st.logs.push({
          gameLabel,
          timestamp: l.timestamp || `${l.inning || 1}회${l.isBottom ? '말' : '초'}`,
          result: r,
          rbi: l.rbi || 0,
        });
      });
    };

    if ((state.zoneMode || 'catcher') === statZoneFilter && (state.gameTimeline || []).length > 0) {
      ingestLogs(state.gameTimeline, '진행중 경기');
    }
    filteredCompletedGames.forEach((g) => {
      ingestLogs(g.gameLogs, `${g.date || ''} 제${g.gameNumber || 1}경기`);
    });

    const finalize = (st) => {
      const avg = st.ab > 0 ? st.hits / st.ab : 0;
      const obpDenom = st.ab + st.bb + st.hbp + st.sf;
      const obp = obpDenom > 0 ? (st.hits + st.bb + st.hbp) / obpDenom : 0;
      const slg = st.ab > 0 ? st.tb / st.ab : 0;
      const ops = obp + slg;
      return { ...st, avg, obp, slg, ops };
    };

    const allPairs = Object.values(pairMap).map(finalize);
    return { pairMap, allPairs, finalize };
  }, [filteredCompletedGames, state.gameTimeline, state.zoneMode, statZoneFilter]);

  const seasonTitleLeaders = useMemo(() => {
    const isSz = statZoneFilter === 'strikezone';
    const rows =
      rankingSource === 'completed'
        ? analyzeCompletedGamesSeasonStats(filteredCompletedGames, state.players)
        : state.players.map((p) => {
            const bRaw = isSz ? p.szBatterRaw : p.batterRaw;
            const bSt = isSz ? p.szBatterStats : p.batterStats;
            const pRaw = isSz ? p.szPitcherRaw : p.pitcherRaw;
            const pSt = isSz ? p.szPitcherStats : p.pitcherStats;
            return {
              player: p,
              ab: bRaw.ab || 0,
              pa: bRaw.pa || 0,
              avg: bSt.avg || 0,
              obp: bSt.obp || 0,
              ops: bSt.ops || 0,
              era: pSt.era || 0,
              wins: pSt.wins || 0,
              pitchingOuts: pRaw.pitchingOuts || 0,
              earnedRuns: pRaw.earnedRuns || 0,
              ip: pSt.ip || '0.0',
            };
          });

    const pickMax = (list, key, minCond) => {
      const eligible = list.filter(minCond);
      if (eligible.length === 0) return null;
      return eligible.reduce((best, cur) => (cur[key] > best[key] ? cur : best), eligible[0]);
    };
    const pickMinEra = (list) => {
      const eligible = list.filter(
        (r) => r.pitchingOuts >= QUALIFIED_MIN_PITCHING_OUTS && Number.isFinite(r.era)
      );
      if (eligible.length === 0) return null;
      return eligible.reduce(
        (best, cur) =>
          cur.era < best.era || (cur.era === best.era && cur.pitchingOuts > best.pitchingOuts)
            ? cur
            : best,
        eligible[0]
      );
    };

    const avgLeader = pickMax(rows, 'avg', (r) => r.pa >= QUALIFIED_MIN_PA && r.ab > 0);
    const obpLeader = pickMax(rows, 'obp', (r) => r.pa >= QUALIFIED_MIN_PA);
    const opsLeader = pickMax(rows, 'ops', (r) => r.pa >= QUALIFIED_MIN_PA);
    const eraLeader = pickMinEra(rows);
    const winsLeader = pickMax(rows, 'wins', (r) => r.wins > 0);
    const ipLeader = pickMax(rows, 'pitchingOuts', (r) => r.pitchingOuts > 0);

    return [
      {
        title: '타율왕',
        leader: avgLeader,
        value: avgLeader ? formatAvg(avgLeader.avg) : '-',
        accent: 'text-emerald-400',
      },
      {
        title: '출루왕',
        leader: obpLeader,
        value: obpLeader ? formatAvg(obpLeader.obp) : '-',
        accent: 'text-emerald-300',
      },
      {
        title: 'OPS왕',
        leader: opsLeader,
        value: opsLeader ? formatOps(opsLeader.ops) : '-',
        accent: 'text-sky-400',
      },
      {
        title: '평균자책점왕',
        leader: eraLeader,
        value: eraLeader ? formatEra(eraLeader.era, eraLeader.pitchingOuts, eraLeader.earnedRuns) : '-',
        accent: 'text-amber-300',
      },
      {
        title: '다승왕',
        leader: winsLeader,
        value: winsLeader ? `${winsLeader.wins}승` : '-',
        accent: 'text-amber-400',
      },
      {
        title: '이닝왕',
        leader: ipLeader,
        value: ipLeader ? `${ipLeader.ip} IP` : '-',
        accent: 'text-violet-300',
      },
    ];
  }, [filteredCompletedGames, state.players, rankingSource, statZoneFilter]);

  // Tab 2: Today's MVP auto-calc
  const todaysMvp = useMemo(() => {
    const ourPlayers = state.players.filter((p) => p.team === 'our');
    if (ourPlayers.length === 0) return null;
    const scores = {};
    ourPlayers.forEach((p) => {
      scores[p.id] = p.batterStats.ops * 10 + p.batterStats.war * 2;
    });
    state.gameTimeline.forEach((log) => {
      if (log.batterId && scores[log.batterId] !== undefined) {
        if (log.result === '홈런') scores[log.batterId] += 15;
        else if (log.result === '3루타') scores[log.batterId] += 10;
        else if (log.result === '2루타') scores[log.batterId] += 7;
        else if (log.result === '1루타') scores[log.batterId] += 4;
        scores[log.batterId] += (log.rbi || 0) * 3;
      }
      if (log.pitcherId && scores[log.pitcherId] !== undefined && log.result === '삼진') {
        scores[log.pitcherId] += 3;
      }
    });
    return ourPlayers.reduce((best, p) => (!best || scores[p.id] > scores[best.id] ? p : best), null);
  }, [state.players, state.gameTimeline]);

  // Tab 2: Edit timeline play result
  const handleSaveTimelineEdit = () => {
    if (!editingPlayLog) return;
    setState((prev) => {
      const updatedTimeline = prev.gameTimeline.map((log) =>
        log.id === editingPlayLog.id ? { ...log, result: editPlayResult, note: `복기 수정됨 (${editPlayResult})` } : log
      );
      return {
        ...prev,
        gameTimeline: updatedTimeline,
      };
    });
    setEditingPlayLog(null);
    showToast('경기 기록이 수정되어 스탯에 반영되었습니다', 'emerald');
  };

  // Tab 3: Shared AI Team Evaluation Helpers
  const getAiPlayerPower = (p) => {
    const tierScore = p.tier === 'S' ? 92 : p.tier === 'A' ? 80 : p.tier === 'B' ? 68 : 56;
    const opsBonus = p.batterStats.ops * 20;
    const eraBonus =
      p.pitcherEligible && p.pitcherRaw.pitchingOuts > 0 && Number.isFinite(p.pitcherStats.era)
        ? Math.max(0, 15 - p.pitcherStats.era * 2)
        : 0;
    return tierScore + opsBonus + eraBonus;
  };

  const getAiPlayerPrefs = (p) => preferredPositionsMap[p.id] || [];
  const getAiPlayerLockedPos = (p) => lockedPositionMap[p.id] || null;
  const getAiPlayerAvoided = (p) => avoidedPositionsMap[p.id] || [];
  const canAiPlayerStartPitch = (p) =>
    !getAiPlayerAvoided(p).includes('P') &&
    (getAiPlayerLockedPos(p) === 'P' || getAiPlayerPrefs(p).includes('P'));

  const assignPositionsForAiTeam = (members) => {
    const defenseSlots = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
    const fielderSlots = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
    const usedSlots = new Set();
    const assignedMap = {};

    // 0) Absolute Priority: Players with a LOCKED position (보직 고정 🔒)
    const lockedMembers = members
      .filter((m) => Boolean(getAiPlayerLockedPos(m)))
      .sort((a, b) => getAiPlayerPower(b) - getAiPlayerPower(a));
    lockedMembers.forEach((m) => {
      const lockPos = getAiPlayerLockedPos(m);
      if (lockPos === 'DH') {
        assignedMap[m.id] = { pos: 'DH', matched: true, hasPrefs: true, locked: true };
      } else if (defenseSlots.includes(lockPos) && !usedSlots.has(lockPos)) {
        usedSlots.add(lockPos);
        assignedMap[m.id] = { pos: lockPos, matched: true, hasPrefs: true, locked: true };
      }
    });

    // 0.5) Lock Starting Pitcher ('P') FIRST if not already taken by a locked starter
    if (!usedSlots.has('P')) {
      const starterPool = members
        .filter((m) => !assignedMap[m.id] && canAiPlayerStartPitch(m))
        .sort((a, b) => {
          const pa = getAiPlayerPrefs(a).length;
          const pb = getAiPlayerPrefs(b).length;
          if (pa !== pb) return pa - pb; // Prefer player who ONLY picked '선발'
          return getAiPlayerPower(b) - getAiPlayerPower(a);
        });
      if (starterPool.length > 0) {
        const chosenStarter = starterPool[0];
        usedSlots.add('P');
        assignedMap[chosenStarter.id] = { pos: 'P', matched: true, hasPrefs: true, locked: false };
      }
    }

    // 1) Remaining players with preferred positions: most-constrained (fewest choices) first, catcher prioritized
    const withPrefs = members
      .filter((m) => (getAiPlayerPrefs(m).length > 0 || Boolean(getAiPlayerLockedPos(m))) && !assignedMap[m.id])
      .sort((a, b) => {
        const pa = getAiPlayerPrefs(a);
        const pb = getAiPlayerPrefs(b);
        if (pa.length !== pb.length) return pa.length - pb.length;
        const aCatcher = pa.includes('C') ? 0 : 1;
        const bCatcher = pb.includes('C') ? 0 : 1;
        if (aCatcher !== bCatcher) return aCatcher - bCatcher;
        return getAiPlayerPower(b) - getAiPlayerPower(a);
      });

    const unmatchedPrefMembers = [];
    withPrefs.forEach((m) => {
      const prefs = getAiPlayerPrefs(m);
      const openPref =
        prefs.find((pos) => fielderSlots.includes(pos) && !usedSlots.has(pos)) ||
        (prefs.includes('DH') ? 'DH' : null);
      if (openPref) {
        if (openPref !== 'DH') usedSlots.add(openPref);
        assignedMap[m.id] = { pos: openPref, matched: true, hasPrefs: true, locked: false };
      } else {
        unmatchedPrefMembers.push(m);
      }
    });

    // 2) Remaining players (no prefs or all prefs already taken) — field positions only, strictly respecting avoided positions (🚫 기피)
    const noPrefs = members.filter(
      (m) => getAiPlayerPrefs(m).length === 0 && !getAiPlayerLockedPos(m) && !assignedMap[m.id]
    );
    // Assign players with MORE avoided positions first (most-constrained first) so everyone stays out of avoided slots
    const remaining = [...noPrefs, ...unmatchedPrefMembers].sort((a, b) => {
      const aa = getAiPlayerAvoided(a).length;
      const ab = getAiPlayerAvoided(b).length;
      if (aa !== ab) return ab - aa;
      return getAiPlayerPower(b) - getAiPlayerPower(a);
    });

    remaining.forEach((m) => {
      const hasPrefs = getAiPlayerPrefs(m).length > 0 || Boolean(getAiPlayerLockedPos(m));
      const avoided = getAiPlayerAvoided(m);
      let chosen = null;
      if (
        m.position &&
        fielderSlots.includes(m.position) &&
        !usedSlots.has(m.position) &&
        !avoided.includes(m.position)
      ) {
        chosen = m.position;
      } else {
        chosen =
          fielderSlots.find((s) => !usedSlots.has(s) && !avoided.includes(s)) ||
          (!avoided.includes('DH') ? 'DH' : fielderSlots.find((s) => !usedSlots.has(s)) || 'DH');
      }
      if (chosen !== 'DH') usedSlots.add(chosen);
      assignedMap[m.id] = {
        pos: chosen,
        matched: false,
        hasPrefs,
        locked: false,
        avoidedViolated: avoided.includes(chosen),
      };
    });

    const allWithPrefs = members.filter(
      (m) => getAiPlayerPrefs(m).length > 0 || Boolean(getAiPlayerLockedPos(m))
    );
    const prefTotal = allWithPrefs.length;
    const prefMatched = allWithPrefs.filter((m) => assignedMap[m.id]?.matched).length;
    const avoidedViolations = members.filter((m) => assignedMap[m.id]?.avoidedViolated).length;
    return { assignedMap, prefTotal, prefMatched, avoidedViolations };
  };

  const buildAiResultFromTeams = (teamAMembers, teamBMembers) => {
    const calcSummary = (members) => {
      const { assignedMap, prefTotal, prefMatched } = assignPositionsForAiTeam(members);
      const avgOps =
        members.length > 0 ? members.reduce((s, m) => s + m.batterStats.ops, 0) / members.length : 0;
      // Starter is strictly the exact player assigned 'P' in the lineup
      const starter = members.find((m) => assignedMap[m.id]?.pos === 'P') || null;
      const pitchers = members.filter((m) => canAiPlayerStartPitch(m) || m.pitcherEligible);
      const validEras = pitchers
        .filter((m) => m.pitcherRaw.pitchingOuts > 0 && Number.isFinite(m.pitcherStats.era))
        .map((m) => m.pitcherStats.era);
      const avgEra = validEras.length > 0 ? validEras.reduce((a, b) => a + b, 0) / validEras.length : 0;
      const totalPower = members.reduce((s, m) => s + getAiPlayerPower(m), 0);
      const tierCounts = { S: 0, A: 0, B: 0, C: 0, rookie: 0 };
      members.forEach((m) => {
        if (m.isRookie) tierCounts.rookie += 1;
        else if (tierCounts[m.tier] !== undefined) tierCounts[m.tier] += 1;
      });
      return { members, starter, avgOps, avgEra, totalPower, assignedMap, prefTotal, prefMatched, tierCounts };
    };

    const sumA = calcSummary(teamAMembers);
    const sumB = calcSummary(teamBMembers);
    const totalP = sumA.totalPower + sumB.totalPower;
    const probA = totalP > 0 ? Number(((sumA.totalPower / totalP) * 100).toFixed(1)) : 50.0;
    const probB = Number((100 - probA).toFixed(1));
    return { teamA: sumA, teamB: sumB, probA, probB };
  };

  // Hydrate saved AI result snapshot once state.players is available (survives page refresh)
  useEffect(() => {
    const snap = pendingAiSnapshotRef.current;
    if (!snap || aiResult || state.players.length === 0) return;
    const pMap = {};
    state.players.forEach((p) => {
      pMap[p.id] = p;
    });
    const membersA = (snap.teamAIds || []).map((id) => pMap[id]).filter(Boolean);
    const membersB = (snap.teamBIds || []).map((id) => pMap[id]).filter(Boolean);
    if (membersA.length > 0 || membersB.length > 0) {
      const rebuilt = buildAiResultFromTeams(membersA, membersB);
      const overlayCustomMap = (teamObj, savedMap) => {
        if (!savedMap || typeof savedMap !== 'object') return teamObj;
        const mergedMap = { ...teamObj.assignedMap };
        teamObj.members.forEach((m) => {
          if (savedMap[m.id] && savedMap[m.id].pos) {
            mergedMap[m.id] = savedMap[m.id];
          }
        });
        const allWithPrefs = teamObj.members.filter(
          (m) => getAiPlayerPrefs(m).length > 0 || Boolean(getAiPlayerLockedPos(m))
        );
        const prefMatched = allWithPrefs.filter((m) => mergedMap[m.id]?.matched).length;
        const starter = teamObj.members.find((m) => mergedMap[m.id]?.pos === 'P') || null;
        return {
          ...teamObj,
          assignedMap: mergedMap,
          prefTotal: allWithPrefs.length,
          prefMatched,
          starter,
        };
      };
      setAiResult({
        ...rebuilt,
        teamA: overlayCustomMap(rebuilt.teamA, snap.assignedMapA),
        teamB: overlayCustomMap(rebuilt.teamB, snap.assignedMapB),
      });
      pendingAiSnapshotRef.current = null;
    }
  }, [state.players, aiResult]);

  // Persist AI balancing pool, preferences, locks, avoids, and generated team result to localStorage
  useEffect(() => {
    try {
      if (typeof window === 'undefined') return;
      const aiResultSnapshot = aiResult
        ? {
            teamAIds: aiResult.teamA.members.map((m) => m.id),
            teamBIds: aiResult.teamB.members.map((m) => m.id),
            assignedMapA: aiResult.teamA.assignedMap || {},
            assignedMapB: aiResult.teamB.assignedMap || {},
          }
        : pendingAiSnapshotRef.current;
      window.localStorage.setItem(
        AI_STATE_STORAGE_KEY,
        JSON.stringify({
          aiPoolPlayerIds,
          selectedAttendees,
          friendGroups,
          preferredPositionsMap,
          lockedPositionMap,
          avoidedPositionsMap,
          aiMode,
          aiResultSnapshot,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [
    aiPoolPlayerIds,
    selectedAttendees,
    friendGroups,
    preferredPositionsMap,
    lockedPositionMap,
    avoidedPositionsMap,
    aiMode,
    aiResult,
  ]);

  // Apply finalized AI teams directly into Tab 1 Lineup Editor (우리팀/상대팀 타순 + 선발 + 배정 수비 포지션)
  const applyAiLineupToEditor = (result) => {
    if (!result) return;
    const teamAIds = result.teamA.members.map((m) => m.id);
    const teamBIds = result.teamB.members.map((m) => m.id);
    const starterA = result.teamA.starter?.id || teamAIds[0] || '';
    const starterB = result.teamB.starter?.id || teamBIds[0] || '';
    const posMapA = result.teamA.assignedMap || {};
    const posMapB = result.teamB.assignedMap || {};

    setState((prev) => {
      const updatedPlayers = prev.players.map((p) => {
        if (teamAIds.includes(p.id)) {
          const assignedPos = posMapA[p.id]?.pos || p.position;
          return { ...p, team: 'our', position: assignedPos };
        }
        if (teamBIds.includes(p.id)) {
          const assignedPos = posMapB[p.id]?.pos || p.position;
          return { ...p, team: 'opponent', position: assignedPos };
        }
        return p;
      });
      const nowTs = Date.now();
      const newOurLineup = teamAIds.slice(0, 12).map((id, i) => ({
        slotId: `our_${nowTs}_${i}`,
        playerId: id,
        originalPlayerId: null,
      }));
      const newOppLineup = teamBIds.slice(0, 12).map((id, i) => ({
        slotId: `opp_${nowTs}_${i}`,
        playerId: id,
        originalPlayerId: null,
      }));
      return {
        ...prev,
        players: updatedPlayers,
        ourLineup: newOurLineup.length ? newOurLineup : prev.ourLineup,
        opponentLineup: newOppLineup.length ? newOppLineup : prev.opponentLineup,
        ourDedicatedPitcherId: starterA,
        oppDedicatedPitcherId: starterB,
        ourCurrentPitcherId: starterA,
        oppCurrentPitcherId: starterB,
        activePitcherId: prev.isBottom ? starterA : starterB,
        ourBatterIndex: 0,
        oppBatterIndex: 0,
      };
    });
  };

  // Check if the current game is still before the first pitch/play (safe to swap 초/말 sides)
  const isPreFirstPlay =
    state.inning === 1 &&
    !state.isBottom &&
    state.outs === 0 &&
    state.awayScore === 0 &&
    state.homeScore === 0 &&
    state.balls === 0 &&
    state.strikes === 0 &&
    !state.bases?.first &&
    !state.bases?.second &&
    !state.bases?.third &&
    (state.gameTimeline || []).length === 0;

  // Swap Top-batting (우리팀·초·원정) <-> Bottom-batting (상대팀·말·홈) right before game starts
  const handleSwapTopBottomSides = () => {
    if (!isPreFirstPlay) {
      showToast('경기 시작 전(1회초 0-0, 첫 투구 전)에만 초·말 공격을 바꿀 수 있습니다', 'amber');
      return;
    }
    setState((prev) => {
      const nextOurLineup = prev.opponentLineup;
      const nextOppLineup = prev.ourLineup;
      const nextOurDedicated = prev.oppDedicatedPitcherId;
      const nextOppDedicated = prev.ourDedicatedPitcherId;
      const nextOurCurrent = prev.oppCurrentPitcherId;
      const nextOppCurrent = prev.ourCurrentPitcherId;
      const swappedPlayers = prev.players.map((p) => {
        if (p.team === 'our') return { ...p, team: 'opponent' };
        if (p.team === 'opponent') return { ...p, team: 'our' };
        return p;
      });
      return {
        ...prev,
        players: swappedPlayers,
        ourLineup: nextOurLineup,
        opponentLineup: nextOppLineup,
        ourDedicatedPitcherId: nextOurDedicated,
        oppDedicatedPitcherId: nextOppDedicated,
        ourCurrentPitcherId: nextOurCurrent,
        oppCurrentPitcherId: nextOppCurrent,
        activePitcherId: prev.isBottom ? nextOurCurrent : nextOppCurrent,
        ourBatterIndex: prev.oppBatterIndex,
        oppBatterIndex: prev.ourBatterIndex,
      };
    });
    if (aiResult) {
      setAiResult((prev) =>
        prev
          ? {
              ...prev,
              teamA: prev.teamB,
              teamB: prev.teamA,
              probA: prev.probB,
              probB: prev.probA,
            }
          : prev
      );
      setSwapPosTarget(null);
    }
    showToast('초 공격(원정) ↔ 말 공격(홈) 팀을 맞바꿨습니다', 'emerald');
  };

  // Swap AI Team A (초 공격) <-> AI Team B (말 공격) directly in Tab 3
  const handleSwapAiTeamSides = () => {
    if (!aiResult) return;
    const swapped = {
      ...aiResult,
      teamA: aiResult.teamB,
      teamB: aiResult.teamA,
      probA: aiResult.probB,
      probB: aiResult.probA,
    };
    setAiResult(swapped);
    setSwapPosTarget(null);
    if (isPreFirstPlay) {
      applyAiLineupToEditor(swapped);
    }
    showToast('A팀(초 공격) ↔ B팀(말 공격) 순서를 맞바꿨습니다', 'emerald');
  };

  // Manual swap/move player between AI Team A and Team B with live win-prob & position recalculation
  const handleMoveAiPlayer = (playerId, fromTeam) => {
    if (!aiResult) return;
    const curA = aiResult.teamA.members;
    const curB = aiResult.teamB.members;
    let movedPlayer = null;
    let nextA = curA;
    let nextB = curB;
    if (fromTeam === 'A') {
      movedPlayer = curA.find((m) => m.id === playerId);
      if (!movedPlayer) return;
      nextA = curA.filter((m) => m.id !== playerId);
      nextB = [...curB, movedPlayer];
    } else {
      movedPlayer = curB.find((m) => m.id === playerId);
      if (!movedPlayer) return;
      nextB = curB.filter((m) => m.id !== playerId);
      nextA = [...curA, movedPlayer];
    }
    const nextResult = buildAiResultFromTeams(nextA, nextB);
    setAiResult(nextResult);
    setSwapPosTarget(null);
    showToast(
      `${movedPlayer.name} → ${fromTeam === 'A' ? 'B팀' : 'A팀'} 이동 (A ${nextResult.probA}% : B ${nextResult.probB}%)`,
      'emerald'
    );
  };

  // Manual position swap between two players on the same AI result team
  const handleSwapAiPositions = (teamKey, playerId) => {
    if (!aiResult) return;
    if (!swapPosTarget || swapPosTarget.teamKey !== teamKey) {
      setSwapPosTarget({ teamKey, playerId });
      return;
    }
    if (swapPosTarget.playerId === playerId) {
      setSwapPosTarget(null);
      return;
    }
    const id1 = swapPosTarget.playerId;
    const id2 = playerId;
    const teamField = teamKey === 'A' ? 'teamA' : 'teamB';
    const teamObj = aiResult[teamField];
    const p1 = teamObj.members.find((m) => m.id === id1);
    const p2 = teamObj.members.find((m) => m.id === id2);
    if (!p1 || !p2) {
      setSwapPosTarget(null);
      return;
    }
    const info1 = teamObj.assignedMap?.[id1] || { pos: p1.position, matched: false, hasPrefs: false };
    const info2 = teamObj.assignedMap?.[id2] || { pos: p2.position, matched: false, hasPrefs: false };
    const pos1 = info1.pos;
    const pos2 = info2.pos;

    const checkMatch = (player, newPos) => {
      const prefs = getAiPlayerPrefs(player);
      const locked = getAiPlayerLockedPos(player);
      const avoided = getAiPlayerAvoided(player);
      const hasPrefs = prefs.length > 0 || Boolean(locked);
      const matched = hasPrefs && (locked === newPos || prefs.includes(newPos));
      return {
        pos: newPos,
        matched,
        hasPrefs,
        locked: locked === newPos,
        avoidedViolated: avoided.includes(newPos),
      };
    };

    const nextAssignedMap = {
      ...teamObj.assignedMap,
      [id1]: checkMatch(p1, pos2),
      [id2]: checkMatch(p2, pos1),
    };
    const allWithPrefs = teamObj.members.filter(
      (m) => getAiPlayerPrefs(m).length > 0 || Boolean(getAiPlayerLockedPos(m))
    );
    const prefMatched = allWithPrefs.filter((m) => nextAssignedMap[m.id]?.matched).length;
    const nextStarter = teamObj.members.find((m) => nextAssignedMap[m.id]?.pos === 'P') || null;

    setAiResult((prev) =>
      prev
        ? {
            ...prev,
            [teamField]: {
              ...prev[teamField],
              assignedMap: nextAssignedMap,
              prefTotal: allWithPrefs.length,
              prefMatched,
              starter: nextStarter,
            },
          }
        : prev
    );
    setSwapPosTarget(null);
    showToast(`${p1.name}(${pos2}) ↔ ${p2.name}(${pos1}) 보직 맞교환 완료`, 'emerald');
  };

  // Tab 3: Canvas Image Generators for Lineup Share (Matchup Card + Field Defense Graphics)
  const drawRoundedRectPath = (ctx, x, y, w, h, r) => {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  };

  const truncateCanvasText = (ctx, text, maxWidth) => {
    const str = String(text || '');
    if (ctx.measureText(str).width <= maxWidth) return str;
    let out = str;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) {
      out = out.slice(0, -1);
    }
    return out + '…';
  };

  const generateAiMatchupDataUrl = (result) => {
    if (!result || typeof document === 'undefined') return '';
    const maxMembers = Math.max(result.teamA.members.length, result.teamB.members.length, 9);
    const W = 1080;
    const rowH = 68;
    const H = Math.max(1220, 480 + maxMembers * rowH + 90);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const fontSans = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';

    // Background
    ctx.fillStyle = '#090f14';
    ctx.fillRect(0, 0, W, H);

    // Header
    ctx.fillStyle = '#34d399';
    ctx.font = `900 34px ${fontSans}`;
    ctx.fillText('스탯로그 · AI 팀 라인업', 52, 74);

    const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 24px ${fontSans}`;
    ctx.textAlign = 'right';
    ctx.fillText(todayStr, W - 52, 72);
    ctx.textAlign = 'left';

    // Win Probability Card
    drawRoundedRectPath(ctx, 48, 104, W - 96, 134, 28);
    ctx.fillStyle = '#111920';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#34d399';
    ctx.font = `900 30px ${fontSans}`;
    ctx.fillText(`A팀 ${result.probA}%`, 80, 154);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 24px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText('예상 승률 밸런스', W / 2, 154);

    ctx.fillStyle = '#38bdf8';
    ctx.font = `900 30px ${fontSans}`;
    ctx.textAlign = 'right';
    ctx.fillText(`B팀 ${result.probB}%`, W - 80, 154);
    ctx.textAlign = 'left';

    // Bar
    const barX = 80;
    const barY = 178;
    const barW = W - 160;
    const barH = 26;
    drawRoundedRectPath(ctx, barX, barY, barW, barH, 13);
    ctx.fillStyle = '#1e293b';
    ctx.fill();

    ctx.save();
    drawRoundedRectPath(ctx, barX, barY, barW, barH, 13);
    ctx.clip();
    const wA = Math.max(0, Math.min(barW, (barW * result.probA) / 100));
    ctx.fillStyle = '#10b981';
    ctx.fillRect(barX, barY, wA, barH);
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(barX + wA, barY, barW - wA, barH);
    ctx.restore();

    // Two Team Columns
    const colW = (W - 96 - 28) / 2;
    const colY = 264;
    const colH = H - colY - 52;
    const teams = [
      { label: 'A팀', data: result.teamA, x: 48, accent: '#34d399', border: 'rgba(16,185,129,0.45)' },
      { label: 'B팀', data: result.teamB, x: 48 + colW + 28, accent: '#38bdf8', border: 'rgba(14,165,233,0.45)' },
    ];

    teams.forEach(({ label, data, x, accent, border }) => {
      drawRoundedRectPath(ctx, x, colY, colW, colH, 28);
      ctx.fillStyle = '#111920';
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Team Title & Count
      ctx.fillStyle = accent;
      ctx.font = `900 34px ${fontSans}`;
      ctx.fillText(label, x + 28, colY + 50);
      ctx.fillStyle = '#94a3b8';
      ctx.font = `700 24px ${fontSans}`;
      ctx.textAlign = 'right';
      ctx.fillText(`${data.members.length}명`, x + colW - 28, colY + 48);
      ctx.textAlign = 'left';

      // Summary Box
      drawRoundedRectPath(ctx, x + 22, colY + 70, colW - 44, 134, 18);
      ctx.fillStyle = '#090f14';
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = data.starter ? '#fcd34d' : '#fb7185';
      ctx.font = `800 24px ${fontSans}`;
      ctx.fillText(
        `선발: ${data.starter ? truncateCanvasText(ctx, data.starter.name, colW - 140) : '선발 없음'}`,
        x + 40,
        colY + 106
      );

      ctx.fillStyle = '#cbd5e1';
      ctx.font = `700 21px ${fontSans}`;
      ctx.fillText(`평균 OPS ${formatOps(data.avgOps)}  ·  ERA ${formatDec2(data.avgEra)}`, x + 40, colY + 142);

      if (data.prefTotal > 0) {
        ctx.fillStyle = '#7dd3fc';
        ctx.font = `800 21px ${fontSans}`;
        ctx.fillText(`희망 보직 반영 ${data.prefMatched}/${data.prefTotal}명`, x + 40, colY + 178);
      }

      // Member Rows
      data.members.forEach((m, idx) => {
        const ry = colY + 224 + idx * rowH;
        drawRoundedRectPath(ctx, x + 22, ry, colW - 44, 56, 14);
        ctx.fillStyle = '#0c131a';
        ctx.fill();

        ctx.fillStyle = '#64748b';
        ctx.font = `800 22px ${fontSans}`;
        ctx.fillText(`${idx + 1}.`, x + 38, ry + 36);

        const tierTag = m.isRookie ? '신입' : m.tier;
        ctx.fillStyle = '#f1f5f9';
        ctx.font = `800 24px ${fontSans}`;
        const nameText = truncateCanvasText(ctx, `${m.name} (${tierTag})`, colW - 210);
        ctx.fillText(nameText, x + 82, ry + 37);

        const info = data.assignedMap?.[m.id];
        const dispPos = info?.pos || m.position;
        const badgeText = info?.locked ? `🔒${dispPos}` : dispPos;
        const badgeW = info?.locked ? 92 : 70;
        const bx = x + colW - 22 - badgeW - 12;
        drawRoundedRectPath(ctx, bx, ry + 10, badgeW, 36, 10);
        if (info?.locked) {
          ctx.fillStyle = 'rgba(251,191,36,0.22)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(251,191,36,0.7)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#fcd34d';
        } else if (info?.hasPrefs && info?.matched) {
          ctx.fillStyle = 'rgba(16,185,129,0.22)';
          ctx.fill();
          ctx.fillStyle = '#6ee7b7';
        } else if (info?.hasPrefs && !info?.matched) {
          ctx.fillStyle = 'rgba(245,158,11,0.22)';
          ctx.fill();
          ctx.fillStyle = '#fcd34d';
        } else {
          ctx.fillStyle = '#1e293b';
          ctx.fill();
          ctx.fillStyle = '#cbd5e1';
        }
        ctx.font = `900 21px ${fontSans}`;
        ctx.textAlign = 'center';
        ctx.fillText(badgeText, bx + badgeW / 2, ry + 35);
        ctx.textAlign = 'left';
      });
    });

    return canvas.toDataURL('image/png');
  };

  const generateFieldLineupDataUrl = (teamLabel, teamData, accentColor = '#6ee7b7') => {
    if (!teamData || typeof document === 'undefined') return '';
    const W = 1080;
    const H = 1440;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const fontSans = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';

    // 1) Outfield Grass Base + subtle mowed stripes
    ctx.fillStyle = '#13732a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let sx = 0; sx < W; sx += 120) {
      ctx.fillRect(sx, 110, 60, H - 110);
    }

    // 2) Top Header Bar
    ctx.fillStyle = '#0e1613';
    ctx.fillRect(0, 0, W, 114);
    ctx.fillStyle = accentColor;
    ctx.font = `900 34px ${fontSans}`;
    ctx.fillText(`${teamLabel} 수비 라인업`, 48, 70);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 24px ${fontSans}`;
    ctx.textAlign = 'right';
    const starterTxt = teamData.starter ? `선발: ${teamData.starter.name}` : '선발 없음';
    ctx.fillText(`${starterTxt} · ${teamData.members.length}명`, W - 48, 69);
    ctx.textAlign = 'left';

    // 3) Baseball Diamond Geometry (modeled cleanly after broadcast lineup field)
    const topY = 435;    // 2nd base
    const midY = 790;    // 1st / 3rd base horizontal line
    const homeY = 1145;  // Home plate
    const cx = W / 2;    // 540
    const dx = 465;      // half-width of diamond

    // Foul lines extending outward past 1B and 3B
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx, homeY);
    ctx.lineTo(cx - dx - 90, midY - 68);
    ctx.moveTo(cx, homeY);
    ctx.lineTo(cx + dx + 90, midY - 68);
    ctx.stroke();

    // Clay Infield Diamond
    ctx.beginPath();
    ctx.moveTo(cx, topY);
    ctx.lineTo(cx + dx, midY);
    ctx.lineTo(cx, homeY);
    ctx.lineTo(cx - dx, midY);
    ctx.closePath();
    const dirtGrad = ctx.createRadialGradient(cx, midY, 40, cx, midY, 520);
    dirtGrad.addColorStop(0, '#c8976e');
    dirtGrad.addColorStop(1, '#b6835c');
    ctx.fillStyle = dirtGrad;
    ctx.fill();

    // Crisp White Basepaths
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Pitcher's Mound subtle circle & rubber
    ctx.beginPath();
    ctx.arc(cx, midY + 12, 54, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(130, 82, 46, 0.22)';
    ctx.fill();

    // Bases (2B, 3B, 1B)
    const drawBaseDiamond = (bx, by, size = 24) => {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-size / 2, -size / 2, size, size);
      ctx.restore();
    };
    drawBaseDiamond(cx, topY, 28);
    drawBaseDiamond(cx - dx, midY, 28);
    drawBaseDiamond(cx + dx, midY, 28);

    // Home Plate & Batter's Boxes + Catcher's Box
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = 4;
    // Left batter's box
    ctx.strokeRect(cx - 72, homeY - 22, 42, 68);
    // Right batter's box
    ctx.strokeRect(cx + 30, homeY - 22, 42, 68);
    // Catcher's box
    ctx.strokeRect(cx - 62, homeY + 54, 124, 54);
    // Home plate pentagon
    ctx.beginPath();
    ctx.moveTo(cx - 18, homeY - 6);
    ctx.lineTo(cx + 18, homeY - 6);
    ctx.lineTo(cx + 18, homeY + 10);
    ctx.lineTo(cx, homeY + 26);
    ctx.lineTo(cx - 18, homeY + 10);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // 4) Map Players to Defensive Coordinates
    const slotCoords = {
      CF: { x: 540, y: 255, label: 'CF' },
      LF: { x: 195, y: 350, label: 'LF' },
      RF: { x: 885, y: 350, label: 'RF' },
      SS: { x: 345, y: 555, label: 'SS' },
      '2B': { x: 735, y: 555, label: '2B' },
      '3B': { x: 185, y: 775, label: '3B' },
      '1B': { x: 895, y: 775, label: '1B' },
      P: { x: 540, y: 805, label: 'P' },
      C: { x: 540, y: 1255, label: 'C' },
    };

    const byPos = {};
    const dhPlayers = [];
    teamData.members.forEach((m) => {
      const pos = teamData.assignedMap?.[m.id]?.pos || m.position || 'DH';
      if (pos === 'DH' || !slotCoords[pos] || byPos[pos]) {
        dhPlayers.push({ player: m, pos });
      } else {
        byPos[pos] = m;
      }
    });

    const drawPlayerPill = (x, y, name, posLabel, isLocked = false) => {
      const cardW = 248;
      const cardH = 128;
      const left = x - cardW / 2;
      const top = y - cardH / 2;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 10;
      drawRoundedRectPath(ctx, left, top, cardW, cardH, 42);
      ctx.fillStyle = '#18211c';
      ctx.fill();
      ctx.restore();

      // Subtle rim
      drawRoundedRectPath(ctx, left, top, cardW, cardH, 42);
      ctx.strokeStyle = isLocked ? 'rgba(251,191,36,0.7)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = isLocked ? 3 : 2;
      ctx.stroke();

      // Top Glowing Accent Bar (like the reference image!)
      drawRoundedRectPath(ctx, x - 34, top + 20, 68, 9, 4.5);
      ctx.fillStyle = isLocked ? '#fcd34d' : accentColor;
      ctx.fill();

      // Player Name
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 31px ${fontSans}`;
      ctx.textAlign = 'center';
      const displayName = truncateCanvasText(ctx, name, cardW - 34);
      ctx.fillText(displayName, x, top + 77);

      // Small Position Label
      ctx.fillStyle = isLocked ? '#fcd34d' : '#94a3b8';
      ctx.font = `800 20px ${fontSans}`;
      ctx.fillText(isLocked ? `🔒 ${posLabel}` : posLabel, x, top + 109);
      ctx.textAlign = 'left';
    };

    Object.entries(slotCoords).forEach(([posKey, coord]) => {
      const m = byPos[posKey];
      if (m) {
        const info = teamData.assignedMap?.[m.id];
        drawPlayerPill(coord.x, coord.y, m.name, coord.label, Boolean(info?.locked));
      }
    });

    // Place DH / extra players cleanly at bottom-right (1st DH) and bottom-left (2nd DH)
    const dhCoords = [
      { x: 885, y: 1255 },
      { x: 195, y: 1255 },
    ];
    dhPlayers.slice(0, 2).forEach((entry, i) => {
      const info = teamData.assignedMap?.[entry.player.id];
      drawPlayerPill(
        dhCoords[i].x,
        dhCoords[i].y,
        entry.player.name,
        entry.pos === 'DH' ? '지타(DH)' : entry.pos,
        Boolean(info?.locked)
      );
    });

    if (dhPlayers.length > 2) {
      const extraNames = dhPlayers
        .slice(2)
        .map((e) => e.player.name)
        .join(' · ');
      drawRoundedRectPath(ctx, 48, H - 72, W - 96, 48, 16);
      ctx.fillStyle = 'rgba(14,22,19,0.88)';
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `800 22px ${fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText(`추가 지타/대기: ${truncateCanvasText(ctx, extraNames, W - 260)}`, W / 2, H - 40);
      ctx.textAlign = 'left';
    }

    // Subtle footer watermark
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = `700 18px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText('STATLOGUE · 스탯로그', W / 2, H - 18);
    ctx.textAlign = 'left';

    return canvas.toDataURL('image/png');
  };

  const openAiSharePreviewModal = () => {
    if (!aiResult) return;
    applyAiLineupToEditor(aiResult);
    const matchup = generateAiMatchupDataUrl(aiResult);
    const fieldA = generateFieldLineupDataUrl('A팀', aiResult.teamA, '#6ee7b7');
    const fieldB = generateFieldLineupDataUrl('B팀', aiResult.teamB, '#38bdf8');
    setAiSharePreviews({ matchup, fieldA, fieldB });
    setAiShareTab('matchup');
    setShowAiShareModal(true);
  };

  const dataUrlToPngFile = async (dataUrl, filename) => {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], filename, { type: 'image/png' });
  };

  const triggerDownloadDataUrl = (dataUrl, filename) => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleShareAllAiImages = async () => {
    if (aiResult) applyAiLineupToEditor(aiResult);
    const today = new Date().toISOString().slice(0, 10);
    const entries = [
      { url: aiSharePreviews.matchup, name: `스탯로그_라인업_${today}.png` },
      { url: aiSharePreviews.fieldA, name: `스탯로그_A팀_수비표지_${today}.png` },
      { url: aiSharePreviews.fieldB, name: `스탯로그_B팀_수비표지_${today}.png` },
    ].filter((e) => Boolean(e.url));
    if (entries.length === 0) return;

    try {
      const files = await Promise.all(entries.map((e) => dataUrlToPngFile(e.url, e.name)));
      if (
        typeof navigator !== 'undefined' &&
        navigator.share &&
        (!navigator.canShare || navigator.canShare({ files }))
      ) {
        await navigator.share({
          title: '스탯로그 AI 팀 라인업 & 수비 표지',
          text: `A팀(${aiResult?.probA ?? 50}%) vs B팀(${aiResult?.probB ?? 50}%) 라인업 및 수비 배치표`,
          files,
        });
        showToast('표지 3장 공유 & 라인업 편집에 자동 반영되었습니다!', 'emerald');
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }

    // Fallback: download all 3 PNG files on desktop / unsupported browsers
    entries.forEach((e, idx) => {
      setTimeout(() => triggerDownloadDataUrl(e.url, e.name), idx * 220);
    });
    showToast('표지 3장 저장 & 라인업 편집에 자동 반영되었습니다!', 'emerald');
  };

  // Generate Broadcast-Style Game Summary Card PNG (1080x1350) for completed game sharing
  const generateGameSummaryCardDataUrl = (game) => {
    if (!game) return '';
    const W = 1080;
    const H = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const fontSans = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

    // Background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#070b11');
    bgGrad.addColorStop(1, '#0f1722');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle top glow
    const glow = ctx.createRadialGradient(W / 2, 160, 40, W / 2, 160, 560);
    glow.addColorStop(0, 'rgba(16, 185, 129, 0.16)');
    glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, 620);

    // Header
    ctx.textAlign = 'center';
    ctx.fillStyle = '#34d399';
    ctx.font = `800 26px ${fontSans}`;
    const modeLabel = game.zoneMode === 'strikezone' ? '스트라이크존 경기' : '포수 경기';
    ctx.fillText(`스탯로그 · 제${game.gameNumber || 1}경기 결과 리포트`, W / 2, 78);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 22px ${fontSans}`;
    ctx.fillText(
      `${game.date || ''}  ·  ${modeLabel}  ·  ${game.inningText || ''} ${game.title || '경기 종료'}`,
      W / 2,
      116
    );

    // Big Scoreboard Hero Card
    const heroX = 56;
    const heroY = 148;
    const heroW = W - 112;
    const heroH = 210;
    drawRoundedRectPath(ctx, heroX, heroY, heroW, heroH, 28);
    ctx.fillStyle = '#111822';
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    const awayWon = (game.awayScore ?? 0) > (game.homeScore ?? 0);
    const homeWon = (game.homeScore ?? 0) > (game.awayScore ?? 0);
    const resultBadgeText = awayWon ? '우리팀 승리' : homeWon ? '상대팀 승리' : '무승부';
    const resultBadgeColor = awayWon ? '#10b981' : homeWon ? '#38bdf8' : '#f59e0b';

    drawRoundedRectPath(ctx, W / 2 - 110, heroY + 22, 220, 42, 21);
    ctx.fillStyle = awayWon
      ? 'rgba(16, 185, 129, 0.18)'
      : homeWon
      ? 'rgba(56, 189, 248, 0.18)'
      : 'rgba(245, 158, 11, 0.18)';
    ctx.fill();
    ctx.fillStyle = resultBadgeColor;
    ctx.font = `900 22px ${fontSans}`;
    ctx.fillText(resultBadgeText, W / 2, heroY + 51);

    // Team names & big scores
    ctx.textAlign = 'center';
    ctx.fillStyle = '#34d399';
    ctx.font = `800 26px ${fontSans}`;
    ctx.fillText('우리팀 (초·원정)', heroX + 220, heroY + 108);
    ctx.fillStyle = awayWon ? '#34d399' : '#f1f5f9';
    ctx.font = `900 76px ${fontSans}`;
    ctx.fillText(String(game.awayScore ?? 0), heroX + 220, heroY + 186);

    ctx.fillStyle = '#475569';
    ctx.font = `900 54px ${fontSans}`;
    ctx.fillText(':', W / 2, heroY + 178);

    ctx.fillStyle = '#38bdf8';
    ctx.font = `800 26px ${fontSans}`;
    ctx.fillText('상대팀 (말·홈)', heroX + heroW - 220, heroY + 108);
    ctx.fillStyle = homeWon ? '#38bdf8' : '#f1f5f9';
    ctx.font = `900 76px ${fontSans}`;
    ctx.fillText(String(game.homeScore ?? 0), heroX + heroW - 220, heroY + 186);

    // Inning-by-Inning Box Score
    const boxY = 384;
    const boxH = 192;
    drawRoundedRectPath(ctx, heroX, boxY, heroW, boxH, 24);
    ctx.fillStyle = '#0c131b';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    const inningKeys = [
      ...Object.keys(game.inningScores?.away || {}).map(Number),
      ...Object.keys(game.inningScores?.home || {}).map(Number),
    ].filter((n) => Number.isFinite(n) && n > 0);
    const maxInn = Math.max(game.regulationInnings === 7 ? 7 : 5, ...inningKeys);
    const innCols = Array.from({ length: maxInn }, (_, i) => i + 1);

    const teamColW = 148;
    const statColW = 68;
    const innAreaW = heroW - teamColW - statColW * 4 - 24;
    const innColW = innAreaW / innCols.length;

    const drawBoxRow = (yPos, label, labelColor, vals, totals, isHeader = false) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = labelColor;
      ctx.font = `${isHeader ? 800 : 900} ${isHeader ? 20 : 24}px ${fontSans}`;
      ctx.fillText(label, heroX + 26, yPos);

      ctx.textAlign = 'center';
      innCols.forEach((n, idx) => {
        const cx = heroX + teamColW + innColW * idx + innColW / 2;
        ctx.fillStyle = isHeader ? '#94a3b8' : '#e2e8f0';
        ctx.font = `${isHeader ? 700 : 800} ${isHeader ? 20 : 24}px ${fontSans}`;
        ctx.fillText(String(vals[idx]), cx, yPos);
      });

      const statStartX = heroX + teamColW + innAreaW + 10;
      totals.forEach((tv, idx) => {
        const cx = statStartX + statColW * idx + statColW / 2;
        ctx.fillStyle = isHeader ? '#94a3b8' : idx === 0 ? labelColor : '#cbd5e1';
        ctx.font = `${idx === 0 || isHeader ? 900 : 700} ${isHeader ? 20 : 25}px ${fontSans}`;
        ctx.fillText(String(tv), cx, yPos);
      });
    };

    drawBoxRow(boxY + 46, '팀', '#94a3b8', innCols, ['R', 'H', 'E', 'B'], true);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(heroX + 20, boxY + 64);
    ctx.lineTo(heroX + heroW - 20, boxY + 64);
    ctx.stroke();

    drawBoxRow(
      boxY + 110,
      '우리팀',
      '#34d399',
      innCols.map((n) => game.inningScores?.away?.[n] ?? '-'),
      [game.awayScore ?? 0, game.teamHits?.away ?? 0, game.teamErrors?.away ?? 0, game.teamWalks?.away ?? 0]
    );
    ctx.beginPath();
    ctx.moveTo(heroX + 20, boxY + 128);
    ctx.lineTo(heroX + heroW - 20, boxY + 128);
    ctx.stroke();

    drawBoxRow(
      boxY + 170,
      '상대팀',
      '#38bdf8',
      innCols.map((n) => game.inningScores?.home?.[n] ?? '-'),
      [game.homeScore ?? 0, game.teamHits?.home ?? 0, game.teamErrors?.home ?? 0, game.teamWalks?.home ?? 0]
    );

    // Pitcher Decisions Card
    const decY = 602;
    const decH = 178;
    drawRoundedRectPath(ctx, heroX, decY, heroW, decH, 24);
    ctx.fillStyle = '#111822';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `800 22px ${fontSans}`;
    ctx.fillText('투수 승리 · 패전 기록', heroX + 30, decY + 42);

    const winNm = game.decisionNames?.win || playerMap[game.decision?.winning_pitcher_id]?.name || '없음';
    const lossNm = game.decisionNames?.loss || playerMap[game.decision?.losing_pitcher_id]?.name || '없음';
    const saveNm = game.decisionNames?.save || playerMap[game.decision?.save_pitcher_id]?.name || null;

    const pillSpecs = [
      { label: '승', name: winNm, bg: 'rgba(16, 185, 129, 0.16)', border: '#10b981', color: '#34d399' },
      { label: '패', name: lossNm, bg: 'rgba(244, 63, 94, 0.16)', border: '#f43f5e', color: '#fb7185' },
      ...(saveNm
        ? [{ label: '세', name: saveNm, bg: 'rgba(56, 189, 248, 0.16)', border: '#38bdf8', color: '#7dd3fc' }]
        : []),
    ];
    const pillW = (heroW - 60 - (pillSpecs.length - 1) * 16) / pillSpecs.length;
    pillSpecs.forEach((ps, idx) => {
      const px = heroX + 30 + idx * (pillW + 16);
      const py = decY + 62;
      drawRoundedRectPath(ctx, px, py, pillW, 60, 16);
      ctx.fillStyle = ps.bg;
      ctx.fill();
      ctx.strokeStyle = ps.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = ps.color;
      ctx.font = `900 22px ${fontSans}`;
      ctx.fillText(`${ps.label}`, px + 18, py + 38);
      ctx.fillStyle = '#f8fafc';
      ctx.font = `800 24px ${fontSans}`;
      ctx.fillText(truncateCanvasText(ctx, ps.name, pillW - 66), px + 52, py + 38);
    });

    const reasonLine = game.decision?.reason_log || '공식 야구 규칙에 따라 승리·패전 투수가 판정되었습니다.';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 19px ${fontSans}`;
    ctx.fillText(truncateCanvasText(ctx, reasonLine, heroW - 60), heroX + 30, decY + 154);

    // Top Batters / Key Performers Card (computed from game.gameLogs)
    const mvpY = 806;
    const mvpH = 446;
    drawRoundedRectPath(ctx, heroX, mvpY, heroW, mvpH, 24);
    ctx.fillStyle = '#111822';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fbbf24';
    ctx.font = `900 24px ${fontSans}`;
    ctx.fillText('주요 타자 활약 (TOP PERFORMERS)', heroX + 30, mvpY + 46);

    const batterMap = {};
    (game.gameLogs || []).forEach((l) => {
      if (!l.batterId) return;
      const r = l.result;
      if (['도루', '도루 저지', '견제사', '폭투', '타석 스킵'].includes(r)) return;
      if (!batterMap[l.batterId]) {
        batterMap[l.batterId] = {
          name: playerMap[l.batterId]?.name || '선수',
          team: l.isBottom ? '상대팀' : '우리팀',
          hits: 0,
          hr: 0,
          rbi: 0,
          bb: 0,
          ab: 0,
        };
      }
      const st = batterMap[l.batterId];
      if (['1루타', '2루타', '3루타', '홈런'].includes(r)) {
        st.hits += 1;
        st.ab += 1;
        if (r === '홈런') st.hr += 1;
      } else if (['삼진', '땅볼 아웃', '뜬공 아웃', '직선타', '병살타', '실책 출루'].includes(r)) {
        st.ab += 1;
      } else if (['볼넷', '사구(몸맞는공)'].includes(r)) {
        st.bb += 1;
      }
      if (l.rbi > 0) st.rbi += l.rbi;
    });

    const topBatters = Object.values(batterMap)
      .filter((b) => b.hits > 0 || b.rbi > 0 || b.bb > 0)
      .sort((a, b) => (b.hr * 4 + b.hits * 2 + b.rbi * 1.5 + b.bb) - (a.hr * 4 + a.hits * 2 + a.rbi * 1.5 + a.bb))
      .slice(0, 5);

    if (topBatters.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = `700 24px ${fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText('기록된 주요 타격 하이라이트가 없습니다', W / 2, mvpY + 230);
    } else {
      topBatters.forEach((b, idx) => {
        const ry = mvpY + 74 + idx * 70;
        drawRoundedRectPath(ctx, heroX + 26, ry, heroW - 52, 58, 16);
        ctx.fillStyle = '#0b1118';
        ctx.fill();
        ctx.strokeStyle = idx === 0 ? 'rgba(251, 191, 36, 0.45)' : '#1e293b';
        ctx.lineWidth = idx === 0 ? 2 : 1.5;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = idx === 0 ? '#fbbf24' : '#94a3b8';
        ctx.font = `900 22px ${fontSans}`;
        ctx.fillText(`${idx + 1}`, heroX + 48, ry + 37);

        ctx.fillStyle = b.team === '우리팀' ? '#34d399' : '#38bdf8';
        ctx.font = `800 18px ${fontSans}`;
        ctx.fillText(b.team, heroX + 82, ry + 36);

        ctx.fillStyle = '#f8fafc';
        ctx.font = `900 25px ${fontSans}`;
        ctx.fillText(truncateCanvasText(ctx, b.name, 260), heroX + 162, ry + 38);

        const parts = [];
        if (b.ab > 0) parts.push(`${b.ab}타수 ${b.hits}안타`);
        if (b.hr > 0) parts.push(`${b.hr}홈런`);
        if (b.rbi > 0) parts.push(`${b.rbi}타점`);
        if (b.bb > 0) parts.push(`${b.bb}출루`);
        ctx.textAlign = 'right';
        ctx.fillStyle = idx === 0 ? '#fde68a' : '#cbd5e1';
        ctx.font = `800 23px ${fontSans}`;
        ctx.fillText(parts.join(' · '), heroX + heroW - 48, ry + 37);
      });
    }

    // Footer
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    ctx.font = `700 20px ${fontSans}`;
    ctx.fillText(`스탯로그 (StatLog) · ${APP_VERSION}`, W / 2, H - 34);

    return canvas.toDataURL('image/png');
  };

  const handleOpenGameSummaryShare = (game) => {
    if (!game) return;
    const url = generateGameSummaryCardDataUrl(game);
    setGameSummaryShareGame(game);
    setGameSummaryImageUrl(url);
  };

  const handleDownloadGameSummaryImage = () => {
    if (!gameSummaryImageUrl || !gameSummaryShareGame) return;
    const fname = `statlog_경기결과_${gameSummaryShareGame.date || 'today'}_${gameSummaryShareGame.gameNumber || 1}경기.png`;
    triggerDownloadDataUrl(gameSummaryImageUrl, fname);
    showToast('경기 결과 요약 카드가 저장되었습니다!', 'emerald');
  };

  const handleShareGameSummaryImage = async () => {
    if (!gameSummaryImageUrl || !gameSummaryShareGame) return;
    const fname = `statlog_경기결과_${gameSummaryShareGame.date || 'today'}_${gameSummaryShareGame.gameNumber || 1}경기.png`;
    try {
      const file = dataUrlToFile(gameSummaryImageUrl, fname);
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `스탯로그 제${gameSummaryShareGame.gameNumber || 1}경기 결과`,
          text: `우리팀 ${gameSummaryShareGame.awayScore} : ${gameSummaryShareGame.homeScore} 상대팀 (${gameSummaryShareGame.inningText || ''} ${gameSummaryShareGame.title || '경기 종료'})`,
          files: [file],
        });
        showToast('경기 결과 카드를 공유했습니다!', 'emerald');
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    triggerDownloadDataUrl(gameSummaryImageUrl, fname);
    showToast('경기 결과 요약 카드가 저장되었습니다!', 'emerald');
  };

  // Tab 3: Reset only AI team result (keep attendees & position preferences)
  const handleResetAiResult = () => {
    pendingAiSnapshotRef.current = null;
    setAiResult(null);
    setSwapPosTarget(null);
    showToast('AI 팀 배정 결과를 초기화했습니다 (명단·보직 설정 유지)', 'emerald');
  };

  // Tab 3: Save current preferred & avoided positions onto each player's profile (persisted in DB)
  const handleSaveAiPositionsToPlayers = () => {
    if (aiPoolPlayerIds.length === 0) {
      showToast('저장할 출석 선수가 없습니다', 'rose');
      return;
    }
    const poolSet = new Set(aiPoolPlayerIds);
    let configuredCount = 0;
    aiPoolPlayerIds.forEach((id) => {
      const prefs = preferredPositionsMap[id] || [];
      const avoids = avoidedPositionsMap[id] || [];
      if (prefs.length > 0 || avoids.length > 0) configuredCount += 1;
    });
    setState((prev) => ({
      ...prev,
      players: prev.players.map((p) => {
        if (!poolSet.has(p.id)) return p;
        return {
          ...p,
          savedPreferredPositions: [...(preferredPositionsMap[p.id] || [])],
          savedAvoidedPositions: [...(avoidedPositionsMap[p.id] || [])],
        };
      }),
    }));
    showToast(
      `출석 선수 ${aiPoolPlayerIds.length}명의 희망·기피 보직을 기본값으로 저장했습니다 (${configuredCount}명 설정됨)`,
      'emerald'
    );
  };

  // Tab 3: Load saved preferred & avoided positions from each player's profile (keeps game-day locks untouched)
  const handleLoadSavedAiPositions = () => {
    if (aiPoolPlayerIds.length === 0) {
      showToast('불러올 출석 선수가 없습니다', 'rose');
      return;
    }
    const poolSet = new Set(aiPoolPlayerIds);
    const nextPrefs = { ...preferredPositionsMap };
    const nextAvoids = { ...avoidedPositionsMap };
    let loadedCount = 0;
    state.players.forEach((p) => {
      if (!poolSet.has(p.id)) return;
      const sp = Array.isArray(p.savedPreferredPositions) ? p.savedPreferredPositions : [];
      const sa = Array.isArray(p.savedAvoidedPositions) ? p.savedAvoidedPositions : [];
      if (sp.length > 0 || sa.length > 0) {
        nextPrefs[p.id] = [...sp];
        nextAvoids[p.id] = [...sa];
        loadedCount += 1;
      }
    });
    if (loadedCount === 0) {
      showToast('저장된 기본 보직이 있는 선수가 없습니다. 먼저 보직을 설정 후 저장하세요', 'amber');
      return;
    }
    setPreferredPositionsMap(nextPrefs);
    setAvoidedPositionsMap(nextAvoids);
    showToast(`${loadedCount}명의 저장된 희망·기피 보직을 불러왔습니다`, 'emerald');
  };

  // Tab 3: AI Team Generator
  const handleGenerateAiTeams = () => {
    const pool = state.players.filter((p) => selectedAttendees.includes(p.id));
    if (pool.length < 2) {
      showToast('최소 2명 이상의 출석 선수를 선택하세요', 'rose');
      return;
    }
    setIsShuffling(true);
    setTimeout(() => {
      const getPower = getAiPlayerPower;
      const getPrefs = getAiPlayerPrefs;
      const canStartPitch = canAiPlayerStartPitch;
      const assignPositionsForTeam = assignPositionsForAiTeam;

      const teamA = [];
      const teamB = [];
      const targetMaxPerTeam = Math.ceil(pool.length / 2);

      // Build active friend-group units (keep grouped friends on the same team)
      const groupedIds = new Set();
      const activeGroupUnits = [];
      friendGroups.forEach((grp) => {
        const members = pool.filter((p) => grp.memberIds.includes(p.id) && !groupedIds.has(p.id));
        if (members.length >= 2) {
          members.forEach((m) => groupedIds.add(m.id));
          activeGroupUnits.push({
            members,
            power: members.reduce((s, m) => s + getPower(m), 0),
          });
        }
      });

      const ungrouped = pool.filter((p) => !groupedIds.has(p.id));

      const scoreTeamWithUnit = (targetTeam, otherTeam, members) => {
        const nextTeam = [...targetTeam, ...members];
        const sumNext = nextTeam.reduce((acc, x) => acc + getPower(x), 0);
        const sumOther = otherTeam.reduce((acc, x) => acc + getPower(x), 0);
        const powerDiff = Math.abs(sumNext - sumOther);

        // Position preference matching & avoided-position penalty
        const { prefTotal, prefMatched, avoidedViolations } = assignPositionsForTeam(nextTeam);
        const unmatchedPenalty = (prefTotal - prefMatched) * 28 + avoidedViolations * 180;

        // Locked position separation: if 2 players lock the same field/battery position, strongly split them across A and B
        let lockedConflictPenalty = 0;
        members.forEach((m) => {
          const lp = getAiPlayerLockedPos(m);
          if (lp && lp !== 'DH') {
            const targetHasSameLock = targetTeam.some((x) => getAiPlayerLockedPos(x) === lp);
            const otherHasSameLock = otherTeam.some((x) => getAiPlayerLockedPos(x) === lp);
            if (targetHasSameLock && !otherHasSameLock) {
              lockedConflictPenalty += 140;
            }
          }
        });

        // Battery coverage: strongly spread starter ('선발') and catcher ('포수') candidates across both teams
        const hasStarter = nextTeam.some((m) => canStartPitch(m));
        const hasC = nextTeam.some((m) => getPrefs(m).includes('C') || getAiPlayerLockedPos(m) === 'C');
        const unitWantsStarter = members.some((m) => canStartPitch(m));
        const unitWantsC = members.some((m) => getPrefs(m).includes('C') || getAiPlayerLockedPos(m) === 'C');
        const targetAlreadyHasStarter = targetTeam.some((m) => canStartPitch(m));
        const targetAlreadyHasC = targetTeam.some((m) => getPrefs(m).includes('C') || getAiPlayerLockedPos(m) === 'C');
        let batteryPenalty = lockedConflictPenalty;
        if (unitWantsStarter && targetAlreadyHasStarter && !otherTeam.some((m) => canStartPitch(m))) {
          batteryPenalty += 95;
        }
        if (unitWantsC && targetAlreadyHasC && !otherTeam.some((m) => getPrefs(m).includes('C'))) {
          batteryPenalty += 45;
        }
        // Gently spread bullpen-eligible ('투수 가능') players across both teams without making them starters
        const unitHasBullpen = members.some((m) => Boolean(m.pitcherEligible));
        if (
          unitHasBullpen &&
          targetTeam.filter((m) => m.pitcherEligible).length >
            otherTeam.filter((m) => m.pitcherEligible).length
        ) {
          batteryPenalty += 12;
        }
        const coverageBonus = (hasStarter ? -6 : 0) + (hasC ? -4 : 0);

        const sizeDiffPenalty = Math.max(0, nextTeam.length - otherTeam.length - 1) * 30;
        return powerDiff + unmatchedPenalty + batteryPenalty + coverageBonus + sizeDiffPenalty;
      };

      const assignUnit = (members) => {
        const aFits = teamA.length + members.length <= targetMaxPerTeam;
        const bFits = teamB.length + members.length <= targetMaxPerTeam;

        if (aFits && !bFits) {
          teamA.push(...members);
          return;
        }
        if (bFits && !aFits) {
          teamB.push(...members);
          return;
        }

        // HARD GUARANTEE: Always ensure BOTH teams get at least one starting pitcher before stacking starters on one side
        const unitHasStarter = members.some((m) => canStartPitch(m));
        if (unitHasStarter) {
          const aHasStarter = teamA.some((m) => canStartPitch(m));
          const bHasStarter = teamB.some((m) => canStartPitch(m));
          if (aHasStarter && !bHasStarter && bFits) {
            teamB.push(...members);
            return;
          }
          if (bHasStarter && !aHasStarter && aFits) {
            teamA.push(...members);
            return;
          }
        }

        const scoreA = scoreTeamWithUnit(teamA, teamB, members);
        const scoreB = scoreTeamWithUnit(teamB, teamA, members);
        if (scoreA <= scoreB) teamA.push(...members);
        else teamB.push(...members);
      };

      if (aiMode === 'balanced') {
        // 1) Assign friend groups containing starters first, then other friend groups
        [...activeGroupUnits]
          .sort((a, b) => {
            const as = a.members.some((m) => canStartPitch(m)) ? 0 : 1;
            const bs = b.members.some((m) => canStartPitch(m)) ? 0 : 1;
            if (as !== bs) return as - bs;
            return b.power - a.power;
          })
          .forEach((u) => assignUnit(u.members));

        // 2) Assign ALL ungrouped starting pitcher candidates FIRST so each team is guaranteed a starter
        const ungroupedStarters = ungrouped
          .filter((p) => canStartPitch(p))
          .sort((a, b) => {
            const al = getAiPlayerLockedPos(a) === 'P' ? 0 : 1;
            const bl = getAiPlayerLockedPos(b) === 'P' ? 0 : 1;
            if (al !== bl) return al - bl;
            const pa = getPrefs(a).length;
            const pb = getPrefs(b).length;
            if (pa !== pb) return pa - pb;
            return getPower(b) - getPower(a);
          });
        const starterIds = new Set(ungroupedStarters.map((p) => p.id));
        ungroupedStarters.forEach((p) => assignUnit([p]));

        // 3) Remaining locked-position & catcher candidates, then bullpen-eligible, then fielders
        const batteryPref = ungrouped
          .filter((p) => !starterIds.has(p.id) && (Boolean(getAiPlayerLockedPos(p)) || getPrefs(p).includes('C')))
          .sort((a, b) => {
            const al = getAiPlayerLockedPos(a) ? 0 : 1;
            const bl = getAiPlayerLockedPos(b) ? 0 : 1;
            if (al !== bl) return al - bl;
            return getPower(b) - getPower(a);
          });
        const batteryIds = new Set([...starterIds, ...batteryPref.map((p) => p.id)]);
        const pitchers = ungrouped
          .filter((p) => !batteryIds.has(p.id) && p.pitcherEligible)
          .sort((a, b) => getPower(b) - getPower(a));
        const fielders = ungrouped
          .filter((p) => !batteryIds.has(p.id) && !p.pitcherEligible)
          .sort((a, b) => {
            const pa = getPrefs(a).length;
            const pb = getPrefs(b).length;
            if ((pa > 0) !== (pb > 0)) return pa > 0 ? -1 : 1;
            return getPower(b) - getPower(a);
          });
        [...batteryPref, ...pitchers, ...fielders].forEach((p) => assignUnit([p]));

        // Stage 2: Local Search 1-for-1 Swap Optimization
        // Optimizes 50:50 win probability + S/A/B/C tier balance + preferred position matching
        // while strictly preserving friend groups, both-teams starter guarantee, and locked positions.
        const totalPoolStarters = pool.filter((p) => canStartPitch(p)).length;
        const totalPoolCatchers = pool.filter(
          (p) => getPrefs(p).includes('C') || getAiPlayerLockedPos(p) === 'C'
        ).length;
        const tierWeights = { S: 1.5, A: 1.25, B: 1.0, C: 1.0 };

        const evaluateBalanceCost = (arrA, arrB) => {
          const sumA = arrA.reduce((s, m) => s + getPower(m), 0);
          const sumB = arrB.reduce((s, m) => s + getPower(m), 0);
          const powerDiff = Math.abs(sumA - sumB);

          const resA = assignPositionsForTeam(arrA);
          const resB = assignPositionsForTeam(arrB);
          const unmatchedPrefs =
            (resA.prefTotal - resA.prefMatched) + (resB.prefTotal - resB.prefMatched);

          // Locked position violation penalty
          let brokenLocks = 0;
          arrA.forEach((m) => {
            const lp = getAiPlayerLockedPos(m);
            if (lp && resA.assignedMap[m.id]?.pos !== lp) brokenLocks += 1;
          });
          arrB.forEach((m) => {
            const lp = getAiPlayerLockedPos(m);
            if (lp && resB.assignedMap[m.id]?.pos !== lp) brokenLocks += 1;
          });

          // Tier distribution penalty (keep each tier S/A/B/C diff <= 1~2, and S+A combined balanced)
          let tierPenalty = 0;
          let highA = 0;
          let highB = 0;
          ['S', 'A', 'B', 'C'].forEach((t) => {
            const cA = arrA.filter((m) => !m.isRookie && m.tier === t).length;
            const cB = arrB.filter((m) => !m.isRookie && m.tier === t).length;
            if (t === 'S' || t === 'A') {
              highA += cA;
              highB += cB;
            }
            const d = Math.abs(cA - cB);
            if (d === 2) tierPenalty += 22 * tierWeights[t];
            else if (d >= 3) tierPenalty += (75 + (d - 2) * 55) * tierWeights[t];
          });
          const rookieDiff = Math.abs(
            arrA.filter((m) => m.isRookie).length - arrB.filter((m) => m.isRookie).length
          );
          if (rookieDiff === 2) tierPenalty += 24;
          else if (rookieDiff >= 3) tierPenalty += 75 + (rookieDiff - 2) * 50;
          const highDiff = Math.abs(highA - highB);
          if (highDiff >= 2) tierPenalty += (highDiff - 1) * 42;

          // Catcher & bullpen distribution
          let batterySpreadPenalty = 0;
          if (totalPoolCatchers >= 2) {
            const aHasC = arrA.some((m) => getPrefs(m).includes('C') || getAiPlayerLockedPos(m) === 'C');
            const bHasC = arrB.some((m) => getPrefs(m).includes('C') || getAiPlayerLockedPos(m) === 'C');
            if (!aHasC || !bHasC) batterySpreadPenalty += 65;
          }
          const bpA = arrA.filter((m) => m.pitcherEligible).length;
          const bpB = arrB.filter((m) => m.pitcherEligible).length;
          const bpDiff = Math.abs(bpA - bpB);
          if (bpDiff >= 2) batterySpreadPenalty += (bpDiff - 1) * 14;

          const avoidedPenalty = ((resA.avoidedViolations || 0) + (resB.avoidedViolations || 0)) * 180;
          return (
            powerDiff * 2.0 +
            tierPenalty +
            unmatchedPrefs * 18 +
            avoidedPenalty +
            brokenLocks * 260 +
            batterySpreadPenalty
          );
        };

        const bothHadStarters =
          totalPoolStarters >= 2 &&
          teamA.some((m) => canStartPitch(m)) &&
          teamB.some((m) => canStartPitch(m));

        let curCost = evaluateBalanceCost(teamA, teamB);
        for (let iter = 0; iter < 40; iter += 1) {
          let bestSwap = null;
          let bestCost = curCost - 0.01;

          for (let i = 0; i < teamA.length; i += 1) {
            const pA = teamA[i];
            if (groupedIds.has(pA.id)) continue;
            for (let j = 0; j < teamB.length; j += 1) {
              const pB = teamB[j];
              if (groupedIds.has(pB.id)) continue;

              // Virtual swap
              teamA[i] = pB;
              teamB[j] = pA;

              // Hard check: never lose starting pitcher on either team when both had one
              const startersOk =
                !bothHadStarters ||
                (teamA.some((m) => canStartPitch(m)) && teamB.some((m) => canStartPitch(m)));

              if (startersOk) {
                const candidateCost = evaluateBalanceCost(teamA, teamB);
                if (candidateCost < bestCost) {
                  bestCost = candidateCost;
                  bestSwap = [i, j];
                }
              }

              // Revert virtual swap
              teamA[i] = pA;
              teamB[j] = pB;
            }
          }

          if (!bestSwap) break;
          const [bi, bj] = bestSwap;
          const tmp = teamA[bi];
          teamA[bi] = teamB[bj];
          teamB[bj] = tmp;
          curCost = bestCost;
        }
      } else {
        // Weighted random draft: place starter-containing friend groups first, then guarantee 1 starter per team
        const starterGroups = activeGroupUnits
          .filter((u) => u.members.some((m) => canStartPitch(m)))
          .sort(() => Math.random() - 0.5);
        const otherGroups = activeGroupUnits
          .filter((u) => !u.members.some((m) => canStartPitch(m)))
          .sort(() => Math.random() - 0.5);
        [...starterGroups, ...otherGroups].forEach((u) => assignUnit(u.members));

        const draftStarters = ungrouped.filter((p) => canStartPitch(p)).sort(() => Math.random() - 0.5);
        const draftStarterIds = new Set(draftStarters.map((p) => p.id));
        draftStarters.forEach((p) => {
          const aHas = teamA.some((m) => canStartPitch(m));
          const bHas = teamB.some((m) => canStartPitch(m));
          const aStarters = teamA.filter((m) => canStartPitch(m)).length;
          const bStarters = teamB.filter((m) => canStartPitch(m)).length;
          if (!aHas && bHas && teamA.length < targetMaxPerTeam) teamA.push(p);
          else if (!bHas && aHas && teamB.length < targetMaxPerTeam) teamB.push(p);
          else if (aStarters < bStarters && teamA.length < targetMaxPerTeam) teamA.push(p);
          else if (bStarters < aStarters && teamB.length < targetMaxPerTeam) teamB.push(p);
          else if (teamA.length <= teamB.length) teamA.push(p);
          else teamB.push(p);
        });

        ['S', 'A', 'B', 'C'].forEach((tier) => {
          const group = ungrouped
            .filter((p) => !draftStarterIds.has(p.id) && p.tier === tier)
            .sort(() => Math.random() - 0.5);
          group.forEach((p) => {
            if (teamA.length <= teamB.length) teamA.push(p);
            else teamB.push(p);
          });
        });
      }

      setAiResult(buildAiResultFromTeams(teamA, teamB));
      setSwapPosTarget(null);
      setIsShuffling(false);
      showToast('AI 팀 밸런싱 배정이 완료되었습니다!', 'emerald');
    }, 400);
  };

  // Apply AI balanced teams directly to Tab 1 Our/Opponent Lineups and start game
  const handleApplyAiTeamsToGame = (regInningsChoice = 5, zoneModeChoice = state.zoneMode) => {
    if (!aiResult) return;
    const regInnings = regInningsChoice === 7 ? 7 : 5;
    const teamAIds = aiResult.teamA.members.map((m) => m.id);
    const teamBIds = aiResult.teamB.members.map((m) => m.id);
    const starterA = aiResult.teamA.starter?.id || teamAIds[0] || '';
    const starterB = aiResult.teamB.starter?.id || teamBIds[0] || '';

    setState((prev) => {
      const updatedPlayers = prev.players.map((p) => {
        if (teamAIds.includes(p.id)) return { ...p, team: 'our' };
        if (teamBIds.includes(p.id)) return { ...p, team: 'opponent' };
        return p;
      });
      const newOurLineup = teamAIds.slice(0, 12).map((id, i) => ({
        slotId: `our_${Date.now()}_${i}`,
        playerId: id,
        originalPlayerId: null,
      }));
      const newOppLineup = teamBIds.slice(0, 12).map((id, i) => ({
        slotId: `opp_${Date.now()}_${i}`,
        playerId: id,
        originalPlayerId: null,
      }));
      return {
        ...prev,
        players: updatedPlayers,
        ourLineup: newOurLineup.length ? newOurLineup : prev.ourLineup,
        opponentLineup: newOppLineup.length ? newOppLineup : prev.opponentLineup,
        ourDedicatedPitcherId: starterA,
        oppDedicatedPitcherId: starterB,
        ourCurrentPitcherId: starterA,
        oppCurrentPitcherId: starterB,
        activePitcherId: starterB,
        regulationInnings: regInnings,
        maxExtraInnings: 7,
        zoneMode: zoneModeChoice === 'strikezone' ? 'strikezone' : 'catcher',
        gameStarted: true,
        inning: 1,
        isBottom: false,
        outs: 0,
        balls: 0,
        strikes: 0,
        bases: { first: null, second: null, third: null },
        awayScore: 0,
        homeScore: 0,
        inningScores: { away: {}, home: {} },
        teamHits: { away: 0, home: 0 },
        teamErrors: { away: 0, home: 0 },
        teamWalks: { away: 0, home: 0 },
        ourBatterIndex: 0,
        oppBatterIndex: 0,
        pitchCount: 0,
        pitcherPitchCounts: {},
        inningWalks: 0,
        virtualOuts: 0,
        pitcherGameRuns: {},
        gameTimeline: [],
        gameHistoryStack: [],
        preGamePlayerStats: capturePreGameStatsSnapshot(updatedPlayers),
        re24Events: [
          {
            type: 'INNING_START',
            pitcherId: starterB,
            pitcherName: updatedPlayers.find((x) => x.id === starterB)?.name || '투수',
          },
        ],
        decisionEvents: [
          {
            type: 'PITCHER_ENTER',
            defendingTeam: 'home',
            pitcherId: starterB,
            pitcherName: updatedPlayers.find((x) => x.id === starterB)?.name || '투수',
            inning: 1,
          },
          {
            type: 'PITCHER_ENTER',
            defendingTeam: 'away',
            pitcherId: starterA,
            pitcherName: updatedPlayers.find((x) => x.id === starterA)?.name || '투수',
            inning: 1,
          },
        ],
      };
    });
    setActiveTab('record');
    showToast(
      regInnings === 5
        ? 'AI 배정 팀으로 정규 5이닝 (연장 7회) 경기가 시작되었습니다!'
        : 'AI 배정 팀으로 정규 7이닝 (연장 없음) 경기가 시작되었습니다!',
      'emerald'
    );
  };

  // Tab 5: Update player avatar (Base64)
  const handleUpdatePlayerAvatar = (playerId, dataUrl) => {
    setState((prev) => ({
      ...prev,
      players: prev.players.map((p) => (p.id === playerId ? { ...p, avatarUrl: dataUrl } : p)),
    }));
    setShowPhotoModal(false);
    showToast('프로필 사진이 저장되었습니다', 'emerald');
  };

  const handleCopyStatCard = (player) => {
    const isSz = statZoneFilter === 'strikezone';
    const bSt = isSz ? player.szBatterStats : player.batterStats;
    const pSt = isSz ? player.szPitcherStats : player.pitcherStats;
    const pRaw = isSz ? player.szPitcherRaw : player.pitcherRaw;
    const modeTag = isSz ? 'S존 기구' : '포수 경기';
    const text = `[스탯로그 스탯 카드 · ${modeTag}]\n${player.name} #${player.jerseyNumber} (${POSITION_KO[player.position]})\n타자: 타율 ${formatAvg(bSt.avg)} | 출루율 ${formatAvg(bSt.obp)} | OPS ${formatOps(bSt.ops)} | 홈런 ${bSt.hr} | 타점 ${bSt.rbi}\n투수: ERA ${formatEra(pSt.era, pRaw.pitchingOuts, pRaw.earnedRuns)} | ${pSt.wins}-${pSt.losses} | 이닝 ${pSt.ip} | 탈삼진 ${pSt.so}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast('스탯 카드 텍스트가 복사되었습니다', 'emerald');
    } catch {
      showToast('복사에 실패했습니다', 'rose');
    }
  };

  const statPlayer = playerMap[selectedStatPlayerId] || state.players[0] || null;
  const activeStatBatter = statPlayer
    ? statZoneFilter === 'strikezone'
      ? statPlayer.szBatterStats
      : statPlayer.batterStats
    : null;
  const activeStatPitcher = statPlayer
    ? statZoneFilter === 'strikezone'
      ? statPlayer.szPitcherStats
      : statPlayer.pitcherStats
    : null;
  const activeStatPitcherRaw = statPlayer
    ? statZoneFilter === 'strikezone'
      ? statPlayer.szPitcherRaw
      : statPlayer.pitcherRaw
    : null;

  const renderAvatar = (player, sizeClass = 'w-10 h-10 text-sm') => {
    if (player?.avatarUrl) {
      return (
        <img
          src={player.avatarUrl}
          alt={player.name}
          className={`${sizeClass} rounded-full object-cover border border-slate-700 shrink-0`}
        />
      );
    }
    const initials = player?.name ? player.name.slice(0, 2) : '?';
    return (
      <div
        className={`${sizeClass} rounded-full bg-gradient-to-br from-emerald-500/30 to-slate-800 border border-slate-700 flex items-center justify-center font-bold text-emerald-300 shrink-0`}
      >
        {initials}
      </div>
    );
  };

  const renderLineupSlotName = (slot) => {
    const activeP = slot.playerId ? playerMap[slot.playerId] : null;
    const origP = slot.originalPlayerId ? playerMap[slot.originalPlayerId] : null;
    if (origP && activeP) {
      return (
        <span className="inline-flex items-center gap-1 flex-wrap">
          <span className="line-through text-slate-500">{origP.name}</span>
          <span className="text-emerald-400 font-bold">→ 대타 {activeP.name} ({activeP.position})</span>
        </span>
      );
    }
    if (activeP) {
      return (
        <span className="font-semibold text-slate-100">
          {activeP.name}{' '}
          <span className="text-xs text-slate-400 font-normal">({activeP.position})</span>
        </span>
      );
    }
    return <span className="text-slate-500 italic">벤치 선수 배정...</span>;
  };

  const isLightTheme = state.theme === 'light';
  const isReadOnlyUser = authRequired && !isAdminUnlocked;

  const hasPlayerRecordedStats = (p) => {
    if (!p) return false;
    const bList = [p.batterRaw, p.szBatterRaw].filter(Boolean);
    const hasBat = bList.some(
      (b) =>
        (b.pa || 0) > 0 ||
        (b.ab || 0) > 0 ||
        (b.hits || 0) > 0 ||
        (b.bb || 0) > 0 ||
        (b.hbp || 0) > 0 ||
        (b.runs || 0) > 0 ||
        (b.rbi || 0) > 0 ||
        (b.sb || 0) > 0
    );
    if (hasBat) return true;
    const pList = [p.pitcherRaw, p.szPitcherRaw].filter(Boolean);
    return pList.some(
      (pr) =>
        (pr.pitchingOuts || 0) > 0 ||
        (pr.hitsAllowed || 0) > 0 ||
        (pr.runsAllowed || 0) > 0 ||
        (pr.earnedRuns || 0) > 0 ||
        (pr.bb || 0) > 0 ||
        (pr.so || 0) > 0 ||
        (pr.wins || 0) > 0 ||
        (pr.losses || 0) > 0 ||
        (pr.saves || 0) > 0 ||
        (pr.holds || 0) > 0
    );
  };

  useEffect(() => {
    if (isReadOnlyUser && (activeTab === 'record' || activeTab === 'ai')) {
      setActiveTab('review');
    }
  }, [isReadOnlyUser, activeTab]);

  return (
    <div className={`min-h-screen bg-slate-950 text-slate-50 flex justify-center ${isLightTheme ? 'statlog-light' : 'statlog-dark'}`}>
      <div className="w-full max-w-[430px] mx-auto min-h-screen bg-slate-950 text-slate-50 shadow-2xl border-x border-slate-800 flex flex-col relative pb-24">
        <style>{`
          /* ===== DARK THEME (Pure OLED Black #000000 + Neutral Charcoal #161616 + Mint #18E299) ===== */
          .statlog-dark,
          .statlog-dark > div {
            background-color: #000000 !important;
            color: #ffffff !important;
            border-color: #1f1f1f !important;
          }
          .statlog-dark header {
            background-color: rgba(0, 0, 0, 0.92) !important;
            border-color: #1f1f1f !important;
          }
          .statlog-dark [class*="bg-slate-900"] {
            background-color: #161616 !important;
            border-color: #262626 !important;
          }
          .statlog-dark [class*="bg-slate-950"]:not(.fixed) {
            background-color: #1f1f1f !important;
          }
          .statlog-dark [class*="bg-slate-800"] {
            background-color: #242424 !important;
          }
          .statlog-dark [class*="border-slate-800"],
          .statlog-dark [class*="border-slate-700"] {
            border-color: #2a2a2a !important;
          }
          .statlog-dark .text-slate-50,
          .statlog-dark .text-slate-100 {
            color: #ffffff !important;
          }
          .statlog-dark .text-slate-200 {
            color: #e4e4e7 !important;
          }
          .statlog-dark .text-slate-300 {
            color: #a1a1aa !important;
          }
          .statlog-dark .text-slate-400 {
            color: #8e8e93 !important;
          }
          .statlog-dark .bg-emerald-500 {
            background-color: #18e299 !important;
          }
          .statlog-dark .text-emerald-400,
          .statlog-dark .text-emerald-300 {
            color: #18e299 !important;
          }

          /* ===== LIGHT THEME (Soft Sky-Blue Pastel & Crisp White Cards) ===== */
          .statlog-light,
          .statlog-light > div {
            background-color: #f3f7fc !important;
            color: #1e293b !important;
            border-color: #dce8f6 !important;
          }
          .statlog-light header {
            background: linear-gradient(180deg, #e8f3ff 0%, #f5f9ff 100%) !important;
            border-color: #d6e7fa !important;
          }
          .statlog-light [class*="bg-slate-900"] {
            background-color: #ffffff !important;
            border-color: #e2ebf5 !important;
            box-shadow: 0 4px 16px rgba(14, 65, 130, 0.06);
          }
          .statlog-light [class*="bg-slate-950"]:not(.fixed) {
            background-color: #f5f8fc !important;
          }
          .statlog-light .fixed[class*="bg-slate-950"] {
            background-color: rgba(15, 23, 42, 0.42) !important;
          }
          .statlog-light [class*="bg-slate-800"] {
            background-color: #eef4fb !important;
          }
          .statlog-light [class*="border-slate-800"],
          .statlog-light [class*="border-slate-700"] {
            border-color: #dce6f2 !important;
          }
          .statlog-light .text-slate-50,
          .statlog-light .text-slate-100,
          .statlog-light .text-slate-200 {
            color: #1e293b !important;
          }
          .statlog-light .text-slate-300 {
            color: #334155 !important;
          }
          .statlog-light .text-slate-400 {
            color: #64748b !important;
          }
          .statlog-light .text-slate-500 {
            color: #7b8ba1 !important;
          }
          .statlog-light .bg-emerald-500 {
            background-color: #bfe0ff !important;
            color: #0052b4 !important;
            border: 1px solid #8ec5ff !important;
          }
          .statlog-light [class*="bg-emerald-500/"] {
            background-color: #e6faf6 !important;
          }
          .statlog-light [class*="border-emerald-500"] {
            border-color: #99e2d0 !important;
          }
          .statlog-light [class*="bg-amber-500/"] {
            background-color: #fff4e8 !important;
          }
          .statlog-light [class*="border-amber-500"] {
            border-color: #fcd6aa !important;
          }
          .statlog-light [class*="bg-sky-500/"] {
            background-color: #eaf4ff !important;
          }
          .statlog-light [class*="border-sky-500"] {
            border-color: #bddbff !important;
          }
          .statlog-light [class*="bg-rose-500/"] {
            background-color: #fff0f3 !important;
          }
          .statlog-light [class*="border-rose-500"] {
            border-color: #fecdd3 !important;
          }
          .statlog-light [class*="bg-orange-500/"] {
            background-color: #fff3e6 !important;
          }
          .statlog-light [class*="border-orange-500"] {
            border-color: #fdba74 !important;
          }
          .statlog-light .text-emerald-300,
          .statlog-light .text-emerald-400,
          .statlog-light [class*="text-emerald-400/"] {
            color: #059669 !important;
          }
          .statlog-light .text-amber-200,
          .statlog-light .text-amber-300,
          .statlog-light .text-amber-400 {
            color: #c25e00 !important;
          }
          .statlog-light .text-sky-300,
          .statlog-light .text-sky-400 {
            color: #0066d9 !important;
          }
          .statlog-light .text-rose-300,
          .statlog-light .text-rose-400,
          .statlog-light .text-rose-500 {
            color: #e11d48 !important;
          }
          .statlog-light .text-orange-300 {
            color: #d95a00 !important;
          }
          .statlog-light .statlog-away-score {
            color: #0070f3 !important;
          }
          .statlog-light .statlog-our-label {
            color: #0066d9 !important;
          }
          .statlog-light .statlog-inning-pill {
            background-color: #e8f3ff !important;
            border-color: #c7e0ff !important;
            color: #0066d9 !important;
          }
          .statlog-light .statlog-header-icon {
            background-color: #dceeff !important;
            border-color: #b8daff !important;
            color: #0066d9 !important;
          }
          .statlog-light .statlog-header-icon svg {
            color: #0066d9 !important;
          }
          .statlog-light .statlog-ver-badge {
            background-color: #e0f0ff !important;
            border-color: #bddbff !important;
            color: #0066d9 !important;
          }
          .statlog-light .statlog-header-btn {
            background-color: #ffffff !important;
            border-color: #d2e4f8 !important;
            color: #0066d9 !important;
            box-shadow: 0 2px 6px rgba(14, 65, 130, 0.08);
          }
          .statlog-light .statlog-lineup-btn {
            background-color: #eaf4ff !important;
            border-color: #93c5fd !important;
            color: #0066d9 !important;
          }
          .statlog-light .statlog-switch-btn {
            background-color: #e8f8f2 !important;
            border-color: #bcebd9 !important;
            color: #1e293b !important;
          }
          .statlog-light .statlog-theme-btn {
            background-color: #f1f6fc !important;
            border-color: #d6e4f5 !important;
            color: #1e293b !important;
          }
          .statlog-light table thead tr {
            background-color: #f5f8fc !important;
          }
          .statlog-light table tbody tr {
            background-color: #ffffff !important;
          }
          .statlog-light [class*="bg-emerald-950"] {
            background-color: #ecfdf5 !important;
            color: #065f46 !important;
          }
          .statlog-light [class*="bg-amber-950"] {
            background-color: #fffbeb !important;
            color: #92400e !important;
          }
          .statlog-light [class*="bg-rose-950"] {
            background-color: #fff1f2 !important;
            color: #9f1239 !important;
          }
          .statlog-light .text-emerald-200 {
            color: #065f46 !important;
          }
          .statlog-light .text-rose-200 {
            color: #9f1239 !important;
          }
          @keyframes chzzkGlitchMain {
            0%, 100% { transform: translate(0, 0); opacity: 1; }
            8% { transform: translate(-4px, 1px); opacity: 0.9; }
            12% { transform: translate(5px, -2px); opacity: 1; }
            16% { transform: translate(-2px, 0); opacity: 0.75; }
            20% { transform: translate(0, 0); opacity: 1; }
            42% { transform: translate(0, 0); opacity: 1; }
            45% { transform: translate(6px, -1px) skewX(-5deg); opacity: 0.85; }
            48% { transform: translate(-5px, 2px) skewX(4deg); opacity: 1; }
            51% { transform: translate(2px, 0); opacity: 0.9; }
            54% { transform: translate(0, 0) skewX(0deg); opacity: 1; }
            78% { transform: translate(0, 0); opacity: 1; }
            81% { transform: translate(-3px, 1px); opacity: 0.8; }
            84% { transform: translate(3px, -1px); opacity: 1; }
            87% { transform: translate(0, 0); opacity: 1; }
          }
          @keyframes chzzkSliceTop {
            0%, 38%, 58%, 100% { opacity: 0; transform: translate(0, 0); }
            10% { opacity: 0.9; transform: translate(-8px, -2px); }
            14% { opacity: 0; transform: translate(6px, 0); }
            44% { opacity: 0.95; transform: translate(10px, -1px); }
            49% { opacity: 0.85; transform: translate(-9px, 1px); }
            53% { opacity: 0; transform: translate(0, 0); }
            80% { opacity: 0.8; transform: translate(6px, 0); }
            84% { opacity: 0; transform: translate(0, 0); }
          }
          @keyframes chzzkSliceBottom {
            0%, 36%, 56%, 100% { opacity: 0; transform: translate(0, 0); }
            11% { opacity: 0.85; transform: translate(9px, 2px); }
            15% { opacity: 0; transform: translate(-5px, 0); }
            45% { opacity: 0.9; transform: translate(-10px, 2px); }
            50% { opacity: 0.85; transform: translate(8px, -1px); }
            54% { opacity: 0; transform: translate(0, 0); }
            81% { opacity: 0.75; transform: translate(-7px, 1px); }
            85% { opacity: 0; transform: translate(0, 0); }
          }
        `}</style>

        {/* Minimalist Chzzk-Style Glitch Intro with Neon Green Notepad Logo */}
        {showIntro && (
          <div
            onClick={() => {
              setIntroExiting(true);
              setTimeout(() => setShowIntro(false), 240);
            }}
            className={`fixed inset-0 z-[100] flex items-center justify-center bg-black cursor-pointer transition-opacity duration-400 ${
              introExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="w-full max-w-[430px] h-full relative flex items-center justify-center overflow-hidden px-6">
              <div className="relative flex items-center justify-center">
                {/* Base Neon Green Notepad SVG with Chzzk Glitch */}
                <div className="relative w-52 h-52 flex items-center justify-center">
                  {/* Main Glitching Notepad */}
                  <svg
                    viewBox="0 0 200 200"
                    className="w-48 h-48 opacity-35"
                    style={{ animation: 'chzzkGlitchMain 1.5s steps(1, end) infinite' }}
                    aria-hidden="true"
                  >
                    {/* Top Spiral Rings */}
                    <rect x="64" y="20" width="10" height="22" rx="5" fill="#00ffa3" />
                    <rect x="95" y="20" width="10" height="22" rx="5" fill="#00ffa3" />
                    <rect x="126" y="20" width="10" height="22" rx="5" fill="#00ffa3" />
                    {/* Notepad Body */}
                    <rect
                      x="42"
                      y="32"
                      width="116"
                      height="144"
                      rx="18"
                      fill="#00ffa3"
                      fillOpacity="0.16"
                      stroke="#00ffa3"
                      strokeWidth="7"
                    />

                  </svg>

                  {/* Glitch Slice Layer 1 (Top Electric Shift) */}
                  <svg
                    viewBox="0 0 200 200"
                    className="w-48 h-48 absolute inset-0 m-auto pointer-events-none"
                    style={{
                      clipPath: 'inset(18% 0 54% 0)',
                      animation: 'chzzkSliceTop 1.5s steps(1, end) infinite',
                    }}
                    aria-hidden="true"
                  >
                    <rect
                      x="42"
                      y="32"
                      width="116"
                      height="144"
                      rx="18"
                      fill="none"
                      stroke="#00ffa3"
                      strokeWidth="7"
                    />

                  </svg>

                  {/* Glitch Slice Layer 2 (Bottom Electric Shift) */}
                  <svg
                    viewBox="0 0 200 200"
                    className="w-48 h-48 absolute inset-0 m-auto pointer-events-none"
                    style={{
                      clipPath: 'inset(56% 0 16% 0)',
                      animation: 'chzzkSliceBottom 1.5s steps(1, end) infinite',
                    }}
                    aria-hidden="true"
                  >
                    <rect
                      x="42"
                      y="32"
                      width="116"
                      height="144"
                      rx="18"
                      fill="none"
                      stroke="#34d399"
                      strokeWidth="7"
                    />

                  </svg>
                </div>

                {/* 2-Line Centered Typography: 스탯 / 로그 */}
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center text-center select-none"
                  style={{ animation: 'chzzkGlitchMain 1.5s steps(1, end) infinite' }}
                >
                  <div className="text-4xl font-black tracking-[0.22em] text-white leading-none pl-2 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                    스탯
                  </div>
                  <div className="text-5xl font-black tracking-[0.14em] text-[#00ffa3] leading-none mt-2 pl-1.5 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]">
                    로그
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

                {/* Sticky Top Bar */}
        <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur border-b border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={triggerIntroAnimation}
              title="인트로 다시 보기"
              className="statlog-header-icon w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 hover:bg-emerald-500/25 flex items-center justify-center shrink-0 transition"
            >
              <Database className="w-4 h-4 text-emerald-400" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-base font-black tracking-tight truncate flex items-center">
                  <span style={{ color: isLightTheme ? '#0066d9' : '#18e299' }}>스탯</span>
                  <span style={{ color: isLightTheme ? '#0066d9' : '#ffffff' }}>로그</span>
                </h1>
                <span className="statlog-ver-badge px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-black text-emerald-300 tracking-tight shrink-0">
                  {APP_VERSION}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {authRequired && (
              <button
                type="button"
                onClick={() => {
                  setAdminAuthError('');
                  setAdminPwInput('');
                  setShowAdminLoginModal(true);
                }}
                title={isAdminUnlocked ? '관리자 잠금 설정' : '관리자 잠금 해제'}
                className={`statlog-header-btn px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition ${
                  isAdminUnlocked
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}
              >
                {isAdminUnlocked ? (
                  <>
                    <Unlock className="w-3.5 h-3.5" />
                    <span>관리자</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>잠김</span>
                  </>
                )}
              </button>
            )}

            {!isReadOnlyUser && (
              <button
                type="button"
                onClick={() => setShowBackupModal(true)}
                title="JSON 백업 / 불러오기"
                className="statlog-header-btn p-2 rounded-xl bg-slate-900 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 transition"
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            {(!authRequired || isAdminUnlocked) && (
              <button
                type="button"
                onClick={() => setShowResetDbModal(true)}
                title="초기 데이터 복원"
                className="statlog-header-btn p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-amber-300 hover:border-amber-500/40 transition"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Floating Toast */}
        {toast && (
          <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-[390px] pointer-events-none">
            <div
              className={`px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-xl border flex items-center gap-2 ${
                toast.tone === 'rose'
                  ? 'bg-rose-950/95 border-rose-500/50 text-rose-200'
                  : toast.tone === 'amber'
                  ? 'bg-amber-950/95 border-amber-500/50 text-amber-200'
                  : 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{toast.message}</span>
            </div>
          </div>
        )}

        {/* Read-Only Mode Notice Banner */}
        {authRequired && !isAdminUnlocked && (
          <div className="mx-3.5 mt-2.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/40 flex items-center justify-between gap-2 text-[11px] text-amber-300 font-semibold">
            <div className="flex items-center gap-1.5 min-w-0">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">읽기 전용 모드 (서버 데이터 수정 잠김)</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setAdminAuthError('');
                setAdminPwInput('');
                setShowAdminLoginModal(true);
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 font-extrabold shrink-0"
            >
              잠금 해제
            </button>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 px-3.5 py-3 space-y-3 overflow-y-auto">
          {/* ================= TAB 1: 경기 기록 ================= */}
          {!isReadOnlyUser && activeTab === 'record' && (
            <>
              {/* Top Utility Strip (3-row x 3-col clean grid, no horizontal scroll) */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 space-y-2">
                {/* Row 1: 1회초 공격 · 공수 교대 · 라이트 */}
                <div className="grid grid-cols-3 gap-1.5">
                  <span
                    className={`px-2 py-1.5 rounded-full text-[11px] font-extrabold tracking-tight border flex items-center justify-center whitespace-nowrap ${
                      state.isBottom
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                    }`}
                  >
                    {state.inning}회{state.isBottom ? '말 수비' : '초 공격'}
                  </span>
                  <button
                    type="button"
                    onClick={handleManualHalfSwitch}
                    className="statlog-switch-btn px-2 py-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-100 text-[11px] font-bold flex items-center justify-center gap-1 border border-slate-700 transition whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3 h-3 text-emerald-400 shrink-0" />
                    공수 교대
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextTheme = isLightTheme ? 'dark' : 'light';
                      setState((prev) => ({ ...prev, theme: nextTheme }));
                      showToast(
                        nextTheme === 'light'
                          ? '밝은(라이트) 테마로 전환되었습니다'
                          : '어두운(다크) 테마로 전환되었습니다',
                        'emerald'
                      );
                    }}
                    title="밝은/어두운 테마 전환"
                    className="statlog-theme-btn px-2 py-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-100 text-[11px] font-bold flex items-center justify-center gap-1 border border-slate-700 transition whitespace-nowrap active:scale-95"
                  >
                    {isLightTheme ? (
                      <>
                        <Moon className="w-3 h-3 text-sky-400 shrink-0" />
                        <span>다크</span>
                      </>
                    ) : (
                      <>
                        <Sun className="w-3 h-3 text-amber-400 shrink-0" />
                        <span>라이트</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Row 2: 되돌리기 · 투수 교체 · 포수(S존) */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={state.gameHistoryStack.length === 0}
                    onClick={handleUndo}
                    className={`px-2 py-1.5 rounded-full text-[11px] font-bold flex items-center justify-center gap-1 border transition whitespace-nowrap ${
                      state.gameHistoryStack.length === 0
                        ? 'bg-slate-950/60 border-slate-800 text-slate-600 cursor-not-allowed'
                        : 'bg-slate-800/80 hover:bg-slate-700 border-slate-700 text-slate-200'
                    }`}
                  >
                    <Undo2 className="w-3 h-3 text-amber-400/80 shrink-0" />
                    되돌리기
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPitcherModal(true)}
                    className="px-2 py-1.5 rounded-full text-[11px] font-bold flex items-center justify-center gap-1 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 transition whitespace-nowrap"
                  >
                    <UserPlus className="w-3 h-3 shrink-0" />
                    투수 교체
                  </button>
                  <span
                    className={`px-2 py-1.5 rounded-full text-[11px] font-black border flex items-center justify-center whitespace-nowrap ${
                      state.zoneMode === 'strikezone'
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-slate-800/80 border-slate-700 text-slate-300'
                    }`}
                  >
                    {state.zoneMode === 'strikezone' ? 'S존 기구' : '포수'}
                  </span>
                </div>

                {/* Row 3: 콜드게임 · 초기화 · 경기 시작 */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowColdGameModal(true)}
                    className="px-2 py-1.5 rounded-full text-[11px] font-bold flex items-center justify-center gap-1 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 transition whitespace-nowrap"
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    콜드게임
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowResetGameModal(true)}
                    className="px-2 py-1.5 rounded-full text-[11px] font-bold flex items-center justify-center gap-1 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 transition whitespace-nowrap"
                  >
                    <RefreshCw className="w-3 h-3 shrink-0" />
                    초기화
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStartInnings(currentRegInnings);
                      setSelectedStartZoneMode(state.zoneMode || 'catcher');
                      setStartGameFromAi(false);
                      setShowStartGameModal(true);
                    }}
                    className="px-2 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-[11px] font-black flex items-center justify-center gap-1 shadow transition active:scale-95 whitespace-nowrap"
                  >
                    <Activity className="w-3 h-3 shrink-0" />
                    경기 시작
                  </button>
                </div>
              </div>

              {/* Dedicated Scoreboard Card + Inning-by-Inning Box Score (5이닝 정규 · 연장 7회) */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-3">
                <div className="grid grid-cols-3 items-center text-center">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400">우리팀 (초·원정)</div>
                    <div className="statlog-away-score text-3xl font-black text-emerald-400 mt-0.5 tabular-nums">
                      {state.awayScore}
                    </div>
                  </div>
                  <div className="flex flex-col items-center">
                    <span className="statlog-inning-pill px-3.5 py-1 rounded-full bg-slate-950 border border-slate-700 text-xs font-extrabold text-slate-100">
                      {state.inning}회{state.isBottom ? '말' : '초'}
                    </span>
                    <span className="text-[10px] text-emerald-400/80 font-bold mt-1">
                      {currentRegInnings === 5 ? '정규 5회 · 연장 7회' : '정규 7회 · 연장 없음'}
                    </span>
                    <span className="text-[10px] text-slate-500 font-medium">
                      가상아웃 {state.virtualOuts}
                    </span>
                    {isPreFirstPlay && (
                      <button
                        type="button"
                        onClick={handleSwapTopBottomSides}
                        className="mt-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[10px] font-extrabold flex items-center gap-1 transition active:scale-95 whitespace-nowrap"
                        title="경기 시작 직전 초 공격(원정)과 말 공격(홈) 팀을 맞바꿉니다"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        초·말 바꾸기
                      </button>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400">상대팀 (말·홈)</div>
                    <div className="text-3xl font-black text-slate-50 mt-0.5 tabular-nums">
                      {state.homeScore}
                    </div>
                  </div>
                </div>

                {/* Inning-by-Inning Box Score Table */}
                {(() => {
                  const totalCols = Math.min(
                    currentMaxInnings,
                    Math.max(currentRegInnings, state.inning)
                  );
                  const inningsList = Array.from({ length: totalCols }, (_, i) => i + 1);
                  return (
                    <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-x-auto">
                      <table className="w-full text-center text-[11px] tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-1.5 px-2 text-left font-bold">팀</th>
                            {inningsList.map((inn) => (
                              <th
                                key={inn}
                                className={`py-1.5 px-1 font-bold ${
                                  inn === state.inning ? 'text-emerald-400' : ''
                                } ${inn > currentRegInnings ? 'text-amber-300' : ''}`}
                              >
                                {inn}
                              </th>
                            ))}
                            <th className="py-1.5 px-1 font-black text-emerald-400 border-l border-slate-800">R</th>
                            <th className="py-1.5 px-1 font-bold text-slate-300">H</th>
                            <th className="py-1.5 px-1 font-bold text-rose-400">E</th>
                            <th className="py-1.5 px-1 font-bold text-sky-400">B</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="border-b border-slate-800/70">
                            <td className="statlog-our-label py-1.5 px-2 text-left font-extrabold text-emerald-300 whitespace-nowrap">
                              우리
                            </td>
                            {inningsList.map((inn) => {
                              const isCur = inn === state.inning && !state.isBottom;
                              const val = state.inningScores?.away?.[inn];
                              const display =
                                val !== undefined
                                  ? val
                                  : inn < state.inning || (inn === state.inning && state.isBottom)
                                  ? 0
                                  : '-';
                              return (
                                <td
                                  key={inn}
                                  className={`py-1.5 px-1 font-bold ${
                                    isCur
                                      ? 'bg-emerald-500/20 text-emerald-300 rounded'
                                      : 'text-slate-200'
                                  }`}
                                >
                                  {display}
                                </td>
                              );
                            })}
                            <td className="py-1.5 px-1 font-black text-emerald-400 border-l border-slate-800">
                              {state.awayScore}
                            </td>
                            <td className="py-1.5 px-1 font-bold text-slate-300">
                              {state.teamHits?.away || 0}
                            </td>
                            <td className="py-1.5 px-1 font-bold text-rose-400">
                              {state.teamErrors?.away || 0}
                            </td>
                            <td className="py-1.5 px-1 font-bold text-sky-300">
                              {state.teamWalks?.away || 0}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1.5 px-2 text-left font-extrabold text-amber-300 whitespace-nowrap">
                              상대
                            </td>
                            {inningsList.map((inn) => {
                              const isCur = inn === state.inning && state.isBottom;
                              const val = state.inningScores?.home?.[inn];
                              const display =
                                val !== undefined ? val : inn < state.inning ? 0 : '-';
                              return (
                                <td
                                  key={inn}
                                  className={`py-1.5 px-1 font-bold ${
                                    isCur
                                      ? 'bg-amber-500/20 text-amber-300 rounded'
                                      : 'text-slate-200'
                                  }`}
                                >
                                  {display}
                                </td>
                              );
                            })}
                            <td className="py-1.5 px-1 font-black text-slate-50 border-l border-slate-800">
                              {state.homeScore}
                            </td>
                            <td className="py-1.5 px-1 font-bold text-slate-300">
                              {state.teamHits?.home || 0}
                            </td>
                            <td className="py-1.5 px-1 font-bold text-rose-400">
                              {state.teamErrors?.home || 0}
                            </td>
                            <td className="py-1.5 px-1 font-bold text-sky-300">
                              {state.teamWalks?.home || 0}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>

              {/* Local Rule Warning Banner (3 walks in inning) */}
              {state.inningWalks >= 3 && (
                <div className="bg-amber-500/10 border border-amber-500 rounded-2xl p-3 flex items-center justify-between gap-2">
                  <div className="flex items-start gap-2 text-xs text-amber-200 font-semibold leading-snug">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      ⚠️ 한 이닝 사사구 3개 도달! 로컬 룰에 따라 투수 교체를 권장합니다.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPitcherModal(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-extrabold shrink-0"
                  >
                    투수 교체하기
                  </button>
                </div>
              )}

              {/* Active Lineup Strip */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black text-slate-100">
                      {state.isBottom ? '상대팀 타순' : '우리팀 타순'}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800 text-slate-400 font-bold">
                      {activeLineup.length}명 + P
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSkipBatter}
                      className="px-2.5 py-1 rounded-full bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-bold transition active:scale-95"
                      title="조퇴·부상 등으로 현재 타자를 아웃 없이 건너뜁니다"
                    >
                      타석 스킵
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLineupModalTeam(state.isBottom ? 'opponent' : 'our');
                        setPinchStep(0);
                        setShowLineupModal(true);
                      }}
                      className="statlog-lineup-btn px-3 py-1 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <ListFilter className="w-3.5 h-3.5" />
                      라인업 편집
                    </button>
                  </div>
                </div>

                {/* Current & On Deck Highlights */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-xl p-2.5">
                    <div className="text-[11px] font-bold text-emerald-400 mb-0.5">현재 타자</div>
                    <div className="text-xs font-black text-slate-50 truncate">
                      {safeBatterSlot ? (
                        <>
                          {(activeBatterIdx % Math.max(1, activeLineup.length)) + 1}번{' '}
                          {currentBatter
                            ? `${currentBatter.name} (#${currentBatter.jerseyNumber})`
                            : '미배정'}
                        </>
                      ) : (
                        <span className="text-slate-500">미배정</span>
                      )}
                    </div>
                  </div>
                  <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5">
                    <div className="text-[11px] font-bold text-slate-400 mb-0.5">대기 타자</div>
                    <div className="text-xs font-black text-slate-100 truncate">
                      {onDeckSlot && onDeckBatter ? (
                        <>
                          {activeLineup.findIndex((s) => s.slotId === onDeckSlot.slotId) + 1}번{' '}
                          {onDeckBatter.name} (#{onDeckBatter.jerseyNumber})
                        </>
                      ) : (
                        <span className="text-slate-500">없음</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Scrollable Batting Order Chips + Dedicated P */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {activeLineup.map((slot, idx) => {
                    const isCurrent = idx === activeBatterIdx % Math.max(1, activeLineup.length);
                    const isOnDeck = onDeckSlot && slot.slotId === onDeckSlot.slotId && !isCurrent;
                    const p = slot.playerId ? playerMap[slot.playerId] : null;
                    const orig = slot.originalPlayerId ? playerMap[slot.originalPlayerId] : null;
                    return (
                      <button
                        key={slot.slotId}
                        type="button"
                        onClick={() =>
                          setState((prev) => ({
                            ...prev,
                            [prev.isBottom ? 'oppBatterIndex' : 'ourBatterIndex']: idx,
                          }))
                        }
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] whitespace-nowrap border shrink-0 transition ${
                          isCurrent
                            ? 'bg-emerald-500/15 text-emerald-300 font-extrabold border-emerald-500'
                            : isOnDeck
                            ? 'bg-amber-500/10 text-amber-300 font-bold border-amber-500/50'
                            : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        {idx + 1}번{' '}
                        {orig && p ? (
                          <span>
                            <span className="line-through opacity-60">{orig.name}</span>→{p.name}
                          </span>
                        ) : p ? (
                          p.name
                        ) : (
                          '빈 타순'
                        )}
                      </button>
                    );
                  })}
                  <div className="px-2.5 py-1.5 rounded-xl text-[11px] whitespace-nowrap border border-slate-700 bg-slate-950 text-slate-300 shrink-0">
                    P:{' '}
                    {playerMap[state.isBottom ? state.oppDedicatedPitcherId : state.ourDedicatedPitcherId]?.name ||
                      '미지정'}
                  </div>
                </div>
              </div>

              {/* Enlarged BSO + Inning Indicator (between Strike & Base) + Base Diamond + Pitcher Bar + Count Buttons */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-3 overflow-hidden">
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  {/* BSO Indicator with numeric counters */}
                  <div className="space-y-2.5 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-black text-emerald-400 w-4">B</span>
                      <div className="flex items-center gap-1.5">
                        {[0, 1, 2].map((i) => (
                          <span
                            key={i}
                            className={`w-5 h-5 rounded-full border-2 transition ${
                              i < state.balls
                                ? 'bg-emerald-400 border-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.6)]'
                                : 'bg-slate-950 border-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-xs font-bold text-slate-400 w-3 text-center tabular-nums">
                        {state.balls}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-black text-amber-400 w-4">S</span>
                      <div className="flex items-center gap-1.5">
                        {[0, 1].map((i) => (
                          <span
                            key={i}
                            className={`w-5 h-5 rounded-full border-2 transition ${
                              i < state.strikes
                                ? 'bg-amber-400 border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.6)]'
                                : 'bg-slate-950 border-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-xs font-bold text-slate-400 w-3 text-center tabular-nums">
                        {state.strikes}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-black text-rose-500 w-4">O</span>
                      <div className="flex items-center gap-1.5">
                        {[0, 1].map((i) => (
                          <span
                            key={i}
                            className={`w-5 h-5 rounded-full border-2 transition ${
                              i < state.outs
                                ? 'bg-rose-500 border-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.6)]'
                                : 'bg-slate-950 border-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-xs font-bold text-slate-400 w-3 text-center tabular-nums">
                        {state.outs}
                      </span>
                    </div>
                  </div>

                  {/* Center Inning Badge positioned directly between Strike (S) and Base Diamond */}
                  <div className="flex flex-col items-center justify-center px-1.5 py-1.5 rounded-xl bg-slate-950/90 border border-slate-800 shrink-0 min-w-[46px]">
                    <span
                      className={`text-[11px] font-black leading-none ${
                        state.isBottom ? 'text-amber-400' : 'text-emerald-400'
                      }`}
                    >
                      {state.isBottom ? '▼' : '▲'}
                    </span>
                    <span className="text-xs font-black text-slate-50 leading-tight mt-0.5">
                      {state.inning}회
                    </span>
                    <span className="text-[10px] font-bold text-slate-400 leading-none mt-0.5">
                      {state.isBottom ? '말' : '초'}
                    </span>
                  </div>

                  {/* Interactive Base Diamond SVG */}
                  <div className="flex flex-col items-center min-w-0 shrink">
                    <svg viewBox="0 0 120 106" className="w-24 h-20 max-w-full select-none">
                      <polygon
                        points="60,18 100,54 60,90 20,54"
                        fill="none"
                        stroke="#334155"
                        strokeWidth="2"
                      />
                      <rect
                        x="56"
                        y="87"
                        width="8"
                        height="8"
                        transform="rotate(45 60 91)"
                        fill="#475569"
                      />
                      {/* 2nd Base */}
                      <g onClick={() => handleToggleBase('second')} className="cursor-pointer">
                        <rect
                          x="50"
                          y="8"
                          width="20"
                          height="20"
                          rx="3"
                          transform="rotate(45 60 18)"
                          fill={state.bases.second ? '#18e299' : isLightTheme ? '#ffffff' : '#1f1f1f'}
                          stroke={state.bases.second?.reachedOnError ? '#f59e0b' : '#10b981'}
                          strokeWidth="2"
                        />
                        <text
                          x="60"
                          y="21"
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="bold"
                          fill={state.bases.second ? '#020617' : isLightTheme ? '#0f172a' : '#e2e8f0'}
                        >
                          2B
                        </text>
                      </g>
                      {/* 1st Base */}
                      <g onClick={() => handleToggleBase('first')} className="cursor-pointer">
                        <rect
                          x="90"
                          y="44"
                          width="20"
                          height="20"
                          rx="3"
                          transform="rotate(45 100 54)"
                          fill={state.bases.first ? '#18e299' : isLightTheme ? '#ffffff' : '#1f1f1f'}
                          stroke={state.bases.first?.reachedOnError ? '#f59e0b' : '#10b981'}
                          strokeWidth="2"
                        />
                        <text
                          x="100"
                          y="57"
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="bold"
                          fill={state.bases.first ? '#020617' : isLightTheme ? '#0f172a' : '#e2e8f0'}
                        >
                          1B
                        </text>
                      </g>
                      {/* 3rd Base */}
                      <g onClick={() => handleToggleBase('third')} className="cursor-pointer">
                        <rect
                          x="10"
                          y="44"
                          width="20"
                          height="20"
                          rx="3"
                          transform="rotate(45 20 54)"
                          fill={state.bases.third ? '#18e299' : isLightTheme ? '#ffffff' : '#1f1f1f'}
                          stroke={state.bases.third?.reachedOnError ? '#f59e0b' : '#10b981'}
                          strokeWidth="2"
                        />
                        <text
                          x="20"
                          y="57"
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="bold"
                          fill={state.bases.third ? '#020617' : isLightTheme ? '#0f172a' : '#e2e8f0'}
                        >
                          3B
                        </text>
                      </g>
                    </svg>
                    <span
                      className={`text-[10px] font-bold text-center ${
                        baseActionMode === 'steal'
                          ? 'text-emerald-400 animate-pulse'
                          : baseActionMode === 'pickoff' || baseActionMode === 'caught_stealing'
                          ? 'text-rose-400 animate-pulse'
                          : 'text-slate-400 font-normal'
                      }`}
                    >
                      {baseActionMode === 'steal'
                        ? '도루할 주자 베이스 선택!'
                        : baseActionMode === 'pickoff'
                        ? '견제사 주자 베이스 선택!'
                        : baseActionMode === 'caught_stealing'
                        ? '도루 저지 주자 베이스 선택!'
                        : !state.bases.first && !state.bases.second && !state.bases.third
                        ? '루상 주자 없음'
                        : `${[
                            state.bases.first ? '1' : null,
                            state.bases.second ? '2' : null,
                            state.bases.third ? '3' : null,
                          ]
                            .filter(Boolean)
                            .join('·')}루 주자`}
                    </span>
                  </div>
                </div>

                {/* Active Pitcher Status Pill */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[11px] text-center text-slate-300 leading-relaxed">
                  <span className="text-sky-400 font-extrabold">
                    투수: {activePitcher?.name || '미지정'}
                  </span>
                  <span className="mx-1.5 text-slate-700">|</span>
                  <span>
                    투구수: <strong className="text-slate-100">{activePitcherPitchCount}구</strong>
                  </span>
                  <span className="mx-1.5 text-slate-700">|</span>
                  <span>
                    실점: <strong className="text-slate-100">{activePitcherGameLine.runs}</strong>{' '}
                    <strong className="text-slate-200">(자책 {activePitcherGameLine.earned})</strong>
                  </span>
                  <span className="mx-1.5 text-slate-700">|</span>
                  <span>
                    이닝 사사구: <strong className="text-slate-100">{state.inningWalks}개</strong>
                  </span>
                </div>

                {/* Large Count Buttons (+1 볼 / +1 스트라이크 / 파울 / 도루 / 리셋) */}
                <div className="flex items-stretch gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddBall}
                    className="flex-1 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs shadow-lg active:scale-95 transition"
                  >
                    +1 볼
                  </button>
                  <button
                    type="button"
                    onClick={handleAddStrike}
                    className="flex-1 py-3.5 px-1 rounded-2xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-[11px] whitespace-nowrap shadow-lg active:scale-95 transition"
                  >
                    +1 스트라이크
                  </button>
                  <button
                    type="button"
                    onClick={handleAddFoul}
                    className="w-14 py-3.5 rounded-2xl bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/40 text-orange-300 font-black text-xs active:scale-95 transition shrink-0"
                  >
                    파울
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!state.bases.first && !state.bases.second && !state.bases.third) {
                        showToast('도루할 주자가 루상에 없습니다. 베이스를 먼저 터치하세요.', 'amber');
                        return;
                      }
                      setBaseActionMode((m) => (m === 'steal' ? null : 'steal'));
                      if (baseActionMode !== 'steal') {
                        showToast('위 베이스 다이아몬드에서 도루할 주자를 터치하세요', 'emerald');
                      }
                    }}
                    className={`w-12 rounded-2xl font-extrabold text-[11px] border flex flex-col items-center justify-center active:scale-95 transition shrink-0 ${
                      baseActionMode === 'steal'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                        : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border-sky-500/40'
                    }`}
                  >
                    <span>도루</span>
                    {baseActionMode === 'steal' && <span className="text-[9px]">선택중</span>}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetCount}
                    className="w-12 rounded-2xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 font-bold text-[10px] border border-slate-700 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                    <span>리셋</span>
                  </button>
                </div>
              </div>

              {/* Glove-Friendly Action Grid */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-3">
                {/* 번트 / 안타 */}
                <div>
                  <div className="text-[11px] font-bold text-emerald-400 mb-1.5">번트 / 안타</div>
                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      onClick={() => recordPlay('번트')}
                      className="py-3 rounded-xl font-extrabold text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 active:scale-95 transition"
                    >
                      번트
                    </button>
                    {['1루타', '2루타', '3루타', '홈런'].map((hitType) => (
                      <button
                        key={hitType}
                        type="button"
                        onClick={() => handleHitButtonClick(hitType)}
                        className={`py-3 rounded-xl font-extrabold text-xs active:scale-95 transition ${
                          hitType === '홈런'
                            ? 'bg-emerald-500 hover:bg-emerald-600 text-slate-950'
                            : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {hitType}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 아웃 */}
                <div>
                  <div className="text-[11px] font-bold text-rose-400 mb-1.5">아웃 / 특수 출루</div>
                  <div className="grid grid-cols-3 gap-1.5 mb-1.5">
                    {['삼진', '땅볼 아웃', '뜬공 아웃'].map((outType) => (
                      <button
                        key={outType}
                        type="button"
                        onClick={() => recordPlay(outType)}
                        className="py-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-extrabold text-xs active:scale-95 transition"
                      >
                        {outType}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={state.outs === 2}
                      onClick={() => recordPlay('병살타')}
                      className={`py-2.5 px-1 rounded-xl font-extrabold text-[11px] border transition ${
                        state.outs === 2
                          ? 'bg-rose-500/10 border-rose-500/20 text-rose-400 opacity-40 cursor-not-allowed pointer-events-none'
                          : 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-500/40 text-rose-300 active:scale-95'
                      }`}
                    >
                      병살타{state.outs === 2 ? ' (불가)' : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => recordPlay('포수 타격방해')}
                      className="py-2.5 px-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-extrabold text-[11px] active:scale-95 transition"
                    >
                      포수 타격방해
                    </button>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => recordPlay('희생플라이')}
                        className="py-2.5 px-0.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-extrabold text-[11px] active:scale-95 transition"
                        title="희생플라이 기록"
                      >
                        희플
                      </button>
                      <button
                        type="button"
                        onClick={handleWildPitch}
                        className={`py-2.5 px-0.5 rounded-xl font-extrabold text-[11px] border active:scale-95 transition ${
                          !state.bases.first && !state.bases.second && !state.bases.third
                            ? 'bg-sky-500/10 border-sky-500/20 text-sky-400/50'
                            : 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-500/40 text-sky-300'
                        }`}
                        title="폭투: 루상 모든 주자 1베이스씩 진루"
                      >
                        폭투
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (!state.bases.first && !state.bases.second && !state.bases.third) {
                          showToast('도루 저지할 주자가 루상에 없습니다.', 'amber');
                          return;
                        }
                        setBaseActionMode((m) => (m === 'caught_stealing' ? null : 'caught_stealing'));
                        if (baseActionMode !== 'caught_stealing') {
                          showToast('위 베이스에서 도루 저지된 주자를 터치하세요', 'rose');
                        }
                      }}
                      className={`py-2.5 px-1 rounded-xl font-extrabold text-[11px] border active:scale-95 transition ${
                        baseActionMode === 'caught_stealing'
                          ? 'bg-rose-500 text-slate-950 border-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.5)]'
                          : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/30 text-rose-300'
                      }`}
                    >
                      도루 저지{baseActionMode === 'caught_stealing' ? ' (선택중)' : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => recordPlay('직선타')}
                      className="py-2.5 px-1 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-extrabold text-[11px] active:scale-95 transition"
                    >
                      직선타
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!state.bases.first && !state.bases.second && !state.bases.third) {
                          showToast('견제사할 주자가 루상에 없습니다.', 'amber');
                          return;
                        }
                        setBaseActionMode((m) => (m === 'pickoff' ? null : 'pickoff'));
                        if (baseActionMode !== 'pickoff') {
                          showToast('위 베이스에서 견제사된 주자를 터치하세요', 'rose');
                        }
                      }}
                      className={`py-2.5 px-1 rounded-xl font-extrabold text-[11px] border active:scale-95 transition ${
                        baseActionMode === 'pickoff'
                          ? 'bg-rose-500 text-slate-950 border-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.5)]'
                          : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/30 text-rose-300'
                      }`}
                    >
                      견제사{baseActionMode === 'pickoff' ? ' (선택중)' : ''}
                    </button>
                  </div>
                </div>

                {/* 사사구 & 실책 / 타점 */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[11px] font-bold text-sky-400 mb-1.5">사사구</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {['볼넷', '사구'].map((bbType) => (
                        <button
                          key={bbType}
                          type="button"
                          onClick={() => recordPlay(bbType)}
                          className="py-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 font-extrabold text-xs active:scale-95 transition"
                        >
                          {bbType}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold text-amber-400 mb-1.5">실책 / 타점</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => recordPlay('실책 출루')}
                        className="py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-extrabold text-xs active:scale-95 transition"
                      >
                        실책 출루
                      </button>
                      <button
                        type="button"
                        onClick={() => recordPlay('+1 타점')}
                        className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-extrabold text-xs active:scale-95 transition"
                      >
                        +1 타점
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Auto-Calculated Stat Footer */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 grid grid-cols-2 gap-2">
                <div className="bg-slate-950 rounded-xl p-2.5 border border-slate-800">
                  <div className="text-[10px] text-slate-400 font-semibold">
                    현재 타자 ({currentBatter?.name || '-'})
                  </div>
                  <div className="text-xs font-black text-emerald-400 mt-0.5">
                    AVG {formatAvg(currentBatter?.batterStats.avg || 0)} / OPS{' '}
                    {formatOps(currentBatter?.batterStats.ops || 0)}
                  </div>
                </div>
                <div className="bg-slate-950 rounded-xl p-2.5 border border-slate-800">
                  <div className="text-[10px] text-slate-400 font-semibold">
                    등판 투수 ({activePitcher?.name || '-'})
                  </div>
                  <div className="text-xs font-black text-amber-400 mt-0.5">
                    {activePitcherPitchCount}구 · {activePitcher?.pitcherStats.ip || '0.0'}IP / ERA{' '}
                    {formatEra(
                      activePitcher?.pitcherStats.era || 0,
                      activePitcher?.pitcherRaw.pitchingOuts || 0,
                      activePitcher?.pitcherRaw.earnedRuns || 0
                    )}
                  </div>
                </div>
              </div>

              {/* Completed Games Score-Only Summary */}
              {state.completedGames && state.completedGames.length > 0 && (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-200">
                      종료된 경기 스코어 요약
                    </span>
                    <span className="text-[11px] font-bold text-emerald-400">
                      총 {state.completedGames.length}경기
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {state.completedGames.map((g) => (
                      <div
                        key={g.id}
                        className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between text-xs"
                      >
                        <span className="text-[11px] font-bold text-slate-400">
                          {g.gameNumber}경기
                        </span>
                        <span className="font-black text-slate-100 tabular-nums">
                          우리팀{' '}
                          <span className="text-emerald-400">{g.awayScore}</span> :{' '}
                          <span className="text-amber-300">{g.homeScore}</span> 상대팀
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                          {g.title}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* One-Click Apply AI Teams to Lineups & Start Game */}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStartInnings(currentRegInnings);
                      setSelectedStartZoneMode(state.zoneMode || 'catcher');
                      setStartGameFromAi(Boolean(aiResult));
                      setShowStartGameModal(true);
                    }}
                    className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition"
                  >
                    <Activity className="w-4 h-4" />
                    새 경기 시작하기 (5이닝 / 7이닝 선택)
                  </button>
                </div>
              )}
            </>
          )}

          {/* ================= TAB 2: 경기 기록 ================= */}
          {activeTab === 'review' && (
            <>
              {/* Today's MVP Banner */}
              <div className="bg-gradient-to-br from-emerald-500/20 via-slate-900 to-slate-900 border border-emerald-500/40 rounded-2xl p-4 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                  <Trophy className="w-6 h-6 text-emerald-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-extrabold text-emerald-400">🏆 오늘의 MVP</div>
                  <div className="text-base font-black text-slate-50 truncate">
                    {todaysMvp ? `${todaysMvp.name} #${todaysMvp.jerseyNumber}` : '데이터 없음'}
                  </div>
                  {todaysMvp && (
                    <div className="text-xs text-slate-300 mt-0.5">
                      타율 {formatAvg(todaysMvp.batterStats.avg)} · OPS{' '}
                      {formatOps(todaysMvp.batterStats.ops)} · 타점 {todaysMvp.batterStats.rbi}
                    </div>
                  )}
                </div>
              </div>

              {/* Dynamic Soft Warning Alert Cards (generated on every +1 타점 click) */}
              <div className="space-y-2.5">
                {(!state.softWarnings || state.softWarnings.length === 0) ? (
                  <div className="rounded-2xl p-3.5 border border-slate-800 bg-slate-900 text-xs text-slate-400 text-center">
                    현재 감지된 힌트 경고가 없습니다. 경기 기록에서 <strong className="text-emerald-300">+1 타점</strong>을 누르면 새 경고창이 생성됩니다.
                  </div>
                ) : (
                  state.softWarnings.map((w) => (
                    <div
                      key={w.id}
                      className={`rounded-2xl p-3.5 border space-y-2.5 ${
                        w.status === 'approved'
                          ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                          : w.status === 'edited'
                          ? 'bg-sky-500/10 border-sky-500/40 text-sky-200'
                          : 'bg-amber-500/10 border-amber-500 text-amber-300'
                      }`}
                    >
                      {w.status === 'pending' && (
                        <>
                          <div className="flex items-start gap-2 text-xs font-semibold leading-relaxed">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                            <span>
                              ⚠️ 힌트 경고: {w.inningText} {w.batterOrder}번 타석({w.batterName})에{' '}
                              {w.basesEmpty ? '주자가 없는 상황에서 ' : ''}&apos;1타점&apos;이
                              기록되었습니다. 오기입인가요?
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setWarningEditForm({
                                  result: w.result || '1루타',
                                  rbi: w.rbi ?? 1,
                                });
                                setEditingWarningId(w.id);
                              }}
                              className="py-2 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs"
                            >
                              수정하기
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExceptionPickerWarningId((prev) => (prev === w.id ? null : w.id))
                              }
                              className="py-2 rounded-xl bg-slate-900 border border-amber-500/50 text-amber-200 font-bold text-xs"
                            >
                              아님, 정상 입력임 (예외 승인)
                            </button>
                          </div>
                          {exceptionPickerWarningId === w.id && (
                            <div className="pt-2 border-t border-amber-500/30 space-y-1.5">
                              <div className="text-[11px] font-bold text-amber-200">
                                예외 사유를 선택하세요:
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {EXCEPTION_REASONS.map((reason) => (
                                  <button
                                    key={reason}
                                    type="button"
                                    onClick={() => {
                                      setState((prev) => ({
                                        ...prev,
                                        softWarnings: (prev.softWarnings || []).map((item) =>
                                          item.id === w.id
                                            ? { ...item, status: 'approved', reason }
                                            : item
                                        ),
                                      }));
                                      setExceptionPickerWarningId(null);
                                      showToast(`예외 승인 완료 (${reason})`, 'emerald');
                                    }}
                                    className="px-2.5 py-1.5 rounded-full bg-slate-950 border border-amber-500/40 text-amber-200 text-[11px] font-bold hover:bg-amber-500/20"
                                  >
                                    {reason}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      {w.status === 'approved' && (
                        <div className="flex items-center justify-between text-xs font-bold gap-2">
                          <span>
                            ✅ 예외 승인 완료 ({w.inningText} {w.batterName} · 사유: {w.reason})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setState((prev) => ({
                                ...prev,
                                softWarnings: (prev.softWarnings || []).map((item) =>
                                  item.id === w.id ? { ...item, status: 'pending', reason: '' } : item
                                ),
                              }))
                            }
                            className="text-[11px] underline text-slate-400 shrink-0"
                          >
                            되돌리기
                          </button>
                        </div>
                      )}

                      {w.status === 'edited' && (
                        <div className="flex items-center justify-between text-xs font-bold gap-2">
                          <span>
                            ✅ 기록 수정 완료 ({w.inningText} {w.batterName} · {w.result}, 타점 {w.rbi})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setState((prev) => ({
                                ...prev,
                                softWarnings: (prev.softWarnings || []).map((item) =>
                                  item.id === w.id ? { ...item, status: 'pending' } : item
                                ),
                              }))
                            }
                            className="text-[11px] underline text-slate-400 shrink-0"
                          >
                            다시 검토
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Interactive Game Timeline */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-slate-100">실시간 경기 타임라인</h2>
                  <span className="text-[11px] text-slate-400">
                    총 {state.gameTimeline.length}건{!isReadOnlyUser ? ' · 터치하여 수정' : ''}
                  </span>
                </div>

                {state.gameTimeline.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    기록된 플레이가 없습니다. 경기 기록 탭에서 타석을 입력해보세요.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {state.gameTimeline.map((log) => {
                      const batter = log.batterId ? playerMap[log.batterId] : null;
                      const pitcher = log.pitcherId ? playerMap[log.pitcherId] : null;
                      return (
                        <button
                          key={log.id}
                          type="button"
                          onClick={() => {
                            if (!isReadOnlyUser && log.type === 'play') {
                              setEditingPlayLog(log);
                              setEditPlayResult(log.result);
                            }
                          }}
                          className="w-full text-left bg-slate-950 hover:bg-slate-800/70 border border-slate-800 rounded-xl p-3 flex items-start justify-between gap-2 transition"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                                {log.timestamp}
                              </span>
                              <span
                                className={`text-xs font-extrabold ${
                                  log.type === 'pitching_change'
                                    ? 'text-amber-300'
                                    : ['1루타', '2루타', '3루타', '홈런'].includes(log.result)
                                    ? 'text-emerald-400'
                                    : 'text-slate-100'
                                }`}
                              >
                                {log.result}
                              </span>
                            </div>
                            <div className="text-xs text-slate-300 truncate">
                              {log.type === 'pitching_change'
                                ? `투수: ${pitcher?.name || '선수'}`
                                : `타자: ${batter?.name || '선수'} vs 투수: ${pitcher?.name || '-'}`}
                            </div>
                            {log.note && (
                              <div className="text-[11px] text-slate-500 truncate">{log.note}</div>
                            )}
                          </div>
                          {log.type === 'play' && (
                            <Edit2 className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-1" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Completed Games History (지난 경기 결과 — 스코어 요약 후 클릭 시 상세 펼침) */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-sm font-extrabold text-slate-100">지난 경기 결과</h2>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    총 {(state.completedGames || []).length}경기 · 터치하여 상세 보기
                  </span>
                </div>

                {(state.completedGames || []).length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-4">
                    아직 완료된 경기가 없습니다. 경기가 종료되면 이곳에 기록됩니다.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(state.completedGames || []).map((game) => {
                      const isExpanded = expandedCompletedGameId === game.id;
                      const isSz = game.zoneMode === 'strikezone';

                      // Fallback derivation for older completed games
                      const winName =
                        game.decisionNames?.win ||
                        playerMap[game.decision?.winning_pitcher_id]?.name ||
                        null;
                      const lossName =
                        game.decisionNames?.loss ||
                        playerMap[game.decision?.losing_pitcher_id]?.name ||
                        null;

                      const rbiAway = game.rbiLeaders?.away || (() => {
                        const m = {};
                        (game.gameLogs || []).forEach((l) => {
                          if (!l.isBottom && l.rbi > 0) {
                            const nm = playerMap[l.batterId]?.name;
                            if (nm) m[nm] = (m[nm] || 0) + l.rbi;
                          }
                        });
                        return Object.entries(m)
                          .map(([name, rbi]) => ({ name, rbi }))
                          .sort((a, b) => b.rbi - a.rbi);
                      })();
                      const rbiHome = game.rbiLeaders?.home || (() => {
                        const m = {};
                        (game.gameLogs || []).forEach((l) => {
                          if (l.isBottom && l.rbi > 0) {
                            const nm = playerMap[l.batterId]?.name;
                            if (nm) m[nm] = (m[nm] || 0) + l.rbi;
                          }
                        });
                        return Object.entries(m)
                          .map(([name, rbi]) => ({ name, rbi }))
                          .sort((a, b) => b.rbi - a.rbi);
                      })();

                      const partAway = game.participants?.away || (() => {
                        const s = new Set();
                        (game.gameLogs || []).forEach((l) => {
                          const nm = l.isBottom ? playerMap[l.pitcherId]?.name : playerMap[l.batterId]?.name;
                          if (nm) s.add(nm);
                        });
                        return Array.from(s);
                      })();
                      const partHome = game.participants?.home || (() => {
                        const s = new Set();
                        (game.gameLogs || []).forEach((l) => {
                          const nm = l.isBottom ? playerMap[l.batterId]?.name : playerMap[l.pitcherId]?.name;
                          if (nm) s.add(nm);
                        });
                        return Array.from(s);
                      })();

                      const inningCount = Math.max(
                        game.regulationInnings === 7 ? 7 : 5,
                        ...Object.keys(game.inningScores?.away || {}).map(Number),
                        ...Object.keys(game.inningScores?.home || {}).map(Number),
                        1
                      );
                      const inningCols = Array.from({ length: inningCount }, (_, i) => i + 1);

                      const calcBoxTotals = () => {
                        const hits = { away: 0, home: 0 };
                        const errors = { away: 0, home: 0 };
                        const walks = { away: 0, home: 0 };
                        (game.gameLogs || []).forEach((l) => {
                          const side = l.isBottom ? 'home' : 'away';
                          if (['1루타', '2루타', '3루타', '홈런'].includes(l.result)) hits[side] += 1;
                          if (l.result === '실책 출루') errors[l.isBottom ? 'away' : 'home'] += 1;
                          if (l.result === '볼넷' || l.result === '사구') walks[side] += 1;
                        });
                        return {
                          hits: game.teamHits || hits,
                          errors: game.teamErrors || errors,
                          walks: game.teamWalks || walks,
                        };
                      };
                      const boxTotals = calcBoxTotals();

                      return (
                        <div
                          key={game.id}
                          className="bg-slate-950/90 border border-slate-800 rounded-xl overflow-hidden"
                        >
                          {/* Collapsed Header: Score Only */}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCompletedGameId(isExpanded ? null : game.id)
                            }
                            className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-900/60 transition"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[11px] font-black text-slate-300 shrink-0">
                                #{game.gameNumber}
                              </span>
                              {game.date && (
                                <span className="text-[10px] text-slate-500 shrink-0">
                                  {game.date}
                                </span>
                              )}
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                                  isSz
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-300'
                                }`}
                              >
                                {isSz ? 'S존' : '포수'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-black tabular-nums text-slate-100">
                                우리팀 <span className="text-emerald-400">{game.awayScore}</span> :{' '}
                                <span className="text-sky-400">{game.homeScore}</span> 상대팀
                              </span>
                              <span className="text-[10px] text-slate-500">
                                {isExpanded ? '▲' : '▼'}
                              </span>
                            </div>
                          </button>

                          {/* Expanded Detail: Scoreboard -> Win/Loss -> RBIs -> Participants */}
                          {isExpanded && (
                            <div className="px-3 pb-3 pt-1 border-t border-slate-800/80 space-y-2.5">
                              {/* 1. Top Scoreboard */}
                              <div className="overflow-x-auto">
                                <table className="w-full text-center text-[10px] tabular-nums border-collapse">
                                  <thead>
                                    <tr className="text-slate-400 border-b border-slate-800">
                                      <th className="py-1 text-left font-bold pl-1">팀</th>
                                      {inningCols.map((n) => (
                                        <th key={n} className="py-1 px-1 font-semibold">
                                          {n}
                                        </th>
                                      ))}
                                      <th className="py-1 px-1.5 font-black text-slate-200 border-l border-slate-800">R</th>
                                      <th className="py-1 px-1.5 font-black text-slate-300">H</th>
                                      <th className="py-1 px-1.5 font-black text-slate-300">E</th>
                                      <th className="py-1 px-1.5 font-black text-slate-300">B</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    <tr className="border-b border-slate-800/60">
                                      <td className="py-1 text-left font-bold text-emerald-400 pl-1 whitespace-nowrap">
                                        우리팀
                                      </td>
                                      {inningCols.map((n) => (
                                        <td key={n} className="py-1 px-1 text-slate-300">
                                          {game.inningScores?.away?.[n] ?? '-'}
                                        </td>
                                      ))}
                                      <td className="py-1 px-1.5 font-black text-emerald-300 border-l border-slate-800">
                                        {game.awayScore}
                                      </td>
                                      <td className="py-1 px-1.5 font-bold text-slate-200">
                                        {boxTotals.hits.away ?? 0}
                                      </td>
                                      <td className="py-1 px-1.5 font-bold text-slate-200">
                                        {boxTotals.errors.away ?? 0}
                                      </td>
                                      <td className="py-1 px-1.5 font-bold text-slate-200">
                                        {boxTotals.walks.away ?? 0}
                                      </td>
                                    </tr>
                                    <tr>
                                      <td className="py-1 text-left font-bold text-sky-400 pl-1 whitespace-nowrap">
                                        상대팀
                                      </td>
                                      {inningCols.map((n) => (
                                        <td key={n} className="py-1 px-1 text-slate-300">
                                          {game.inningScores?.home?.[n] ?? '-'}
                                        </td>
                                      ))}
                                      <td className="py-1 px-1.5 font-black text-sky-300 border-l border-slate-800">
                                        {game.homeScore}
                                      </td>
                                      <td className="py-1 px-1.5 font-bold text-slate-200">
                                        {boxTotals.hits.home ?? 0}
                                      </td>
                                      <td className="py-1 px-1.5 font-bold text-slate-200">
                                        {boxTotals.errors.home ?? 0}
                                      </td>
                                      <td className="py-1 px-1.5 font-bold text-slate-200">
                                        {boxTotals.walks.home ?? 0}
                                      </td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>

                              {/* 2. Win / Loss Pitchers (compact under scoreboard) */}
                              <div className="flex items-center justify-center gap-3 text-[10px] text-slate-400 bg-slate-900/70 rounded-lg py-1 px-2">
                                <span>
                                  승:{' '}
                                  <strong className="text-emerald-300">
                                    {winName || '없음'}
                                  </strong>
                                </span>
                                <span className="text-slate-700">|</span>
                                <span>
                                  패:{' '}
                                  <strong className="text-rose-300">
                                    {lossName || '없음'}
                                  </strong>
                                </span>
                                {game.title && (
                                  <>
                                    <span className="text-slate-700">|</span>
                                    <span className="text-slate-400">{game.title}</span>
                                  </>
                                )}
                              </div>

                              {/* 3. RBI Hitters per Team */}
                              <div className="grid grid-cols-2 gap-2">
                                <div className="bg-slate-900/60 border border-slate-800/80 rounded-lg p-2 space-y-1">
                                  <div className="text-[10px] font-extrabold text-emerald-400">
                                    우리팀 타점
                                  </div>
                                  {rbiAway.length === 0 ? (
                                    <div className="text-[10px] text-slate-500">기록 없음</div>
                                  ) : (
                                    <div className="flex flex-wrap gap-1">
                                      {rbiAway.map((r) => (
                                        <span
                                          key={r.name}
                                          className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-200 text-[10px] font-bold"
                                        >
                                          {r.name} ({r.rbi})
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="bg-slate-900/60 border border-slate-800/80 rounded-lg p-2 space-y-1">
                                  <div className="text-[10px] font-extrabold text-sky-400">
                                    상대팀 타점
                                  </div>
                                  {rbiHome.length === 0 ? (
                                    <div className="text-[10px] text-slate-500">기록 없음</div>
                                  ) : (
                                    <div className="flex flex-wrap gap-1">
                                      {rbiHome.map((r) => (
                                        <span
                                          key={r.name}
                                          className="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-200 text-[10px] font-bold"
                                        >
                                          {r.name} ({r.rbi})
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* 4. Participating Players per Team (one per line) */}
                              <div className="grid grid-cols-2 gap-2">
                                <div className="bg-slate-900/40 border border-slate-800/60 rounded-lg p-2 space-y-1">
                                  <div className="text-[10px] font-bold text-emerald-400/90">
                                    우리팀 참여 ({partAway.length})
                                  </div>
                                  {partAway.length > 0 ? (
                                    <div className="space-y-0.5 text-[10px] text-slate-200">
                                      {partAway.map((nm) => (
                                        <div key={nm} className="truncate">
                                          {nm}
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <div className="text-[10px] text-slate-500">-</div>
                                  )}
                                </div>
                                <div className="bg-slate-900/40 border border-slate-800/60 rounded-lg p-2 space-y-1">
                                  <div className="text-[10px] font-bold text-sky-400/90">
                                    상대팀 참여 ({partHome.length})
                                  </div>
                                  {partHome.length > 0 ? (
                                    <div className="space-y-0.5 text-[10px] text-slate-200">
                                      {partHome.map((nm) => (
                                        <div key={nm} className="truncate">
                                          {nm}
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <div className="text-[10px] text-slate-500">-</div>
                                  )}
                                </div>
                              </div>

                              {/* 5. Share Game Summary Card PNG */}
                              <button
                                type="button"
                                onClick={() => handleOpenGameSummaryShare(game)}
                                className="w-full py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-extrabold text-[11px] flex items-center justify-center gap-1.5 transition active:scale-95"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                                경기 결과 요약 카드 이미지 공유 / 저장
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* ================= TAB 3: AI 팀 배정 ================= */}
          {!isReadOnlyUser && activeTab === 'ai' && (
            <>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-50 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      AI 팀 밸런싱
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      출석 선수와 투수 가능 여부를 체크하세요 ({selectedAttendees.length}명 선택)
                    </p>
                  </div>
                  {(aiPoolPlayerIds.length > 0 || aiResult) && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {aiResult && (
                        <button
                          type="button"
                          onClick={handleResetAiResult}
                          className="px-2 py-1 rounded-lg bg-slate-950 hover:bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-bold flex items-center gap-1 transition"
                          title="배정된 A팀/B팀 결과만 초기화합니다"
                        >
                          <RotateCcw className="w-3 h-3" />
                          결과 초기화
                        </button>
                      )}
                      {aiPoolPlayerIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiPoolPlayerIds([]);
                            setSelectedAttendees([]);
                            setPreferredPositionsMap({});
                            setLockedPositionMap({});
                            setAvoidedPositionsMap({});
                            setOpenPrefPosPlayerId(null);
                            setPrefSelectMode('prefer');
                            setSwapPosTarget(null);
                            setFriendGroups([]);
                            setDraftGroupMemberIds([]);
                            setIsCreatingGroup(false);
                            pendingAiSnapshotRef.current = null;
                            setAiResult(null);
                            showToast('AI 팀 밸런싱 선수 목록을 비웠습니다', 'emerald');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-rose-500/15 border border-slate-700 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 text-[11px] font-bold transition"
                        >
                          전체 비우기
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Mode Toggle */}
                <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setAiMode('balanced')}
                    className={`py-2 px-2 rounded-lg text-[11px] font-extrabold transition ${
                      aiMode === 'balanced'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    밸런스드 AI 모드 (50:50)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiMode('weighted')}
                    className={`py-2 px-2 rounded-lg text-[11px] font-extrabold transition ${
                      aiMode === 'weighted'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    가중치 랜덤 드래프트
                  </button>
                </div>

                {/* Saved Default Positions Bar (Method 1) */}
                {aiPoolPlayerIds.length > 0 && (() => {
                  const savedDefaultsCount = state.players.filter(
                    (p) =>
                      aiPoolPlayerIds.includes(p.id) &&
                      ((Array.isArray(p.savedPreferredPositions) && p.savedPreferredPositions.length > 0) ||
                        (Array.isArray(p.savedAvoidedPositions) && p.savedAvoidedPositions.length > 0))
                  ).length;
                  return (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={handleSaveAiPositionsToPlayers}
                        className="py-1.5 px-2 rounded-xl bg-slate-950 hover:bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-extrabold flex items-center justify-center gap-1 transition active:scale-95"
                        title="현재 설정한 희망·기피 보직을 각 선수 프로필의 기본값으로 저장합니다"
                      >
                        <Database className="w-3.5 h-3.5 shrink-0" />
                        <span>보직 기본값 저장</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleLoadSavedAiPositions}
                        className="py-1.5 px-2 rounded-xl bg-slate-950 hover:bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[11px] font-extrabold flex items-center justify-center gap-1 transition active:scale-95"
                        title="선수 프로필에 저장된 기본 희망·기피 보직을 한 번에 불러옵니다"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          저장된 보직 불러오기{savedDefaultsCount > 0 ? ` (${savedDefaultsCount})` : ''}
                        </span>
                      </button>
                    </div>
                  );
                })()}

                {/* Attendee & Pitcher List */}
                {aiPoolPlayerIds.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-950/50 px-3 py-6 text-center space-y-1">
                    <div className="text-xs font-bold text-slate-300">
                      추가된 선수가 없습니다
                    </div>
                    <div className="text-[11px] text-slate-500">
                      아래 &lsquo;전체 선수 중 추가하기&rsquo; 버튼에서 밸런싱할 선수를 선택하세요.
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    {state.players
                      .filter((p) => aiPoolPlayerIds.includes(p.id))
                      .map((p) => {
                        const checked = selectedAttendees.includes(p.id);
                        const prefs = preferredPositionsMap[p.id] || [];
                        const lockedPos = lockedPositionMap[p.id] || null;
                        const avoided = avoidedPositionsMap[p.id] || [];
                        const isPrefOpen = openPrefPosPlayerId === p.id;
                        return (
                          <div
                            key={p.id}
                            className={`rounded-xl border transition ${
                              checked
                                ? 'bg-slate-950 border-slate-700'
                                : 'bg-slate-950/40 border-slate-800/60 opacity-60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedAttendees((prev) =>
                                    prev.includes(p.id)
                                      ? prev.filter((id) => id !== p.id)
                                      : [...prev, p.id]
                                  )
                                }
                                className="flex items-center gap-2 text-left flex-1 min-w-0"
                              >
                                <div
                                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                    checked
                                      ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                      : 'border-slate-600'
                                  }`}
                                >
                                  {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-100 truncate">
                                    {p.name}{' '}
                                    <span className="text-slate-400 font-normal">#{p.jerseyNumber}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {p.position} · 티어 {p.tier} · OPS {formatOps(p.batterStats.ops)}
                                  </div>
                                  {(lockedPos || prefs.length > 0 || avoided.length > 0) && (
                                    <div className="text-[10px] font-bold mt-0.5 flex items-center gap-1.5 flex-wrap">
                                      {lockedPos && (
                                        <span className="text-amber-300">🔒 고정: {lockedPos}</span>
                                      )}
                                      {prefs.filter((c) => c !== lockedPos).length > 0 && (
                                        <span className="text-sky-300">
                                          희망: {prefs.filter((c) => c !== lockedPos).join(' · ')}
                                        </span>
                                      )}
                                      {avoided.length > 0 && (
                                        <span className="text-rose-400">
                                          🚫 기피: {avoided.join(' · ')}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setState((prev) => ({
                                      ...prev,
                                      players: prev.players.map((x) =>
                                        x.id === p.id ? { ...x, pitcherEligible: !x.pitcherEligible } : x
                                      ),
                                    }))
                                  }
                                  className={`px-1.5 py-1 rounded-lg text-[10px] font-bold border shrink-0 transition ${
                                    p.pitcherEligible
                                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                      : 'bg-slate-900 border-slate-700 text-slate-500'
                                  }`}
                                >
                                  투수 가능
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPrefSelectMode('prefer');
                                    setOpenPrefPosPlayerId((prev) => (prev === p.id ? null : p.id));
                                  }}
                                  className={`px-1.5 py-1 rounded-lg text-[10px] font-bold border shrink-0 transition ${
                                    isPrefOpen
                                      ? 'bg-sky-500 text-slate-950 border-sky-400'
                                      : lockedPos
                                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                                      : prefs.length > 0
                                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                                      : avoided.length > 0
                                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {lockedPos
                                    ? `🔒${lockedPos}${avoided.length > 0 ? `·🚫${avoided.length}` : prefs.length > 1 ? `+${prefs.length - 1}` : ''}`
                                    : prefs.length > 0
                                    ? `희망(${prefs.length})${avoided.length > 0 ? `·🚫${avoided.length}` : ''}`
                                    : avoided.length > 0
                                    ? `🚫기피(${avoided.length})`
                                    : '희망 보직'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAiPoolPlayerIds((prev) => prev.filter((id) => id !== p.id));
                                    setSelectedAttendees((prev) => prev.filter((id) => id !== p.id));
                                    setPreferredPositionsMap((prev) => {
                                      const next = { ...prev };
                                      delete next[p.id];
                                      return next;
                                    });
                                    setLockedPositionMap((prev) => {
                                      const next = { ...prev };
                                      delete next[p.id];
                                      return next;
                                    });
                                    setAvoidedPositionsMap((prev) => {
                                      const next = { ...prev };
                                      delete next[p.id];
                                      return next;
                                    });
                                    if (openPrefPosPlayerId === p.id) setOpenPrefPosPlayerId(null);
                                    setFriendGroups((prev) =>
                                      prev
                                        .map((g) => ({
                                          ...g,
                                          memberIds: g.memberIds.filter((id) => id !== p.id),
                                        }))
                                        .filter((g) => g.memberIds.length >= 2)
                                    );
                                  }}
                                  className="p-1 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition"
                                  title="밸런싱 목록에서 제외"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {isPrefOpen && (() => {
                              const handleTapPos = (code) => {
                                if (prefSelectMode === 'avoid') {
                                  const alreadyAvoided = avoided.includes(code);
                                  setAvoidedPositionsMap((prev) => {
                                    const cur = prev[p.id] || [];
                                    const nextList = alreadyAvoided
                                      ? cur.filter((c) => c !== code)
                                      : [...cur, code];
                                    return { ...prev, [p.id]: nextList };
                                  });
                                  if (!alreadyAvoided) {
                                    // Remove from preferred & locked to prevent contradiction
                                    setPreferredPositionsMap((prev) => {
                                      const cur = prev[p.id] || [];
                                      return cur.includes(code)
                                        ? { ...prev, [p.id]: cur.filter((c) => c !== code) }
                                        : prev;
                                    });
                                    if (lockedPos === code) {
                                      setLockedPositionMap((prev) => {
                                        const next = { ...prev };
                                        delete next[p.id];
                                        return next;
                                      });
                                    }
                                  }
                                  return;
                                }

                                if (prefSelectMode === 'lock') {
                                  const isCurrentlyLocked = lockedPos === code;
                                  setLockedPositionMap((prev) => {
                                    const next = { ...prev };
                                    if (isCurrentlyLocked) delete next[p.id];
                                    else next[p.id] = code;
                                    return next;
                                  });
                                  if (!isCurrentlyLocked) {
                                    setPreferredPositionsMap((prev) => {
                                      const cur = prev[p.id] || [];
                                      return cur.includes(code) ? prev : { ...prev, [p.id]: [...cur, code] };
                                    });
                                    setAvoidedPositionsMap((prev) => {
                                      const cur = prev[p.id] || [];
                                      return cur.includes(code)
                                        ? { ...prev, [p.id]: cur.filter((c) => c !== code) }
                                        : prev;
                                    });
                                  }
                                  return;
                                }

                                // Default: 'prefer' mode
                                const alreadyIn = prefs.includes(code);
                                setPreferredPositionsMap((prev) => {
                                  const cur = prev[p.id] || [];
                                  const nextList = alreadyIn
                                    ? cur.filter((c) => c !== code)
                                    : [...cur, code];
                                  return { ...prev, [p.id]: nextList };
                                });
                                if (!alreadyIn) {
                                  setAvoidedPositionsMap((prev) => {
                                    const cur = prev[p.id] || [];
                                    return cur.includes(code)
                                      ? { ...prev, [p.id]: cur.filter((c) => c !== code) }
                                      : prev;
                                  });
                                } else if (lockedPos === code) {
                                  setLockedPositionMap((prev) => {
                                    const next = { ...prev };
                                    delete next[p.id];
                                    return next;
                                  });
                                }
                              };

                              return (
                                <div className="px-2.5 pb-2.5 pt-1.5 border-t border-slate-800/80 space-y-2">
                                  <div className="flex items-center justify-between gap-1 text-[10px]">
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => setPrefSelectMode('prefer')}
                                        className={`px-2 py-0.5 rounded-md border font-extrabold transition ${
                                          prefSelectMode === 'prefer'
                                            ? 'bg-sky-500 text-slate-950 border-sky-400'
                                            : 'bg-slate-900 text-sky-300 border-sky-500/40'
                                        }`}
                                      >
                                        희망
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPrefSelectMode('lock')}
                                        className={`px-2 py-0.5 rounded-md border font-extrabold flex items-center gap-0.5 transition ${
                                          prefSelectMode === 'lock'
                                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                                            : 'bg-slate-900 text-amber-300 border-amber-500/40'
                                        }`}
                                      >
                                        <Lock className="w-2.5 h-2.5" />
                                        고정
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPrefSelectMode('avoid')}
                                        className={`px-2 py-0.5 rounded-md border font-extrabold transition ${
                                          prefSelectMode === 'avoid'
                                            ? 'bg-rose-500 text-white border-rose-400'
                                            : 'bg-slate-900 text-rose-300 border-rose-500/40'
                                        }`}
                                      >
                                        🚫 기피
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {(prefs.length > 0 || lockedPos || avoided.length > 0) && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setPreferredPositionsMap((prev) => {
                                              const next = { ...prev };
                                              delete next[p.id];
                                              return next;
                                            });
                                            setLockedPositionMap((prev) => {
                                              const next = { ...prev };
                                              delete next[p.id];
                                              return next;
                                            });
                                            setAvoidedPositionsMap((prev) => {
                                              const next = { ...prev };
                                              delete next[p.id];
                                              return next;
                                            });
                                          }}
                                          className="text-rose-400 hover:text-rose-300 font-bold"
                                        >
                                          초기화
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPrefSelectMode('prefer');
                                          setOpenPrefPosPlayerId(null);
                                        }}
                                        className="text-emerald-400 hover:text-emerald-300 font-bold"
                                      >
                                        완료
                                      </button>
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-3 gap-1.5">
                                    <div className="grid grid-cols-2 gap-1">
                                      {[
                                        { code: 'P', label: '선발', title: '선발 투수 (P)' },
                                        { code: 'DH', label: '지타', title: '지명타자 (DH)' },
                                      ].map((halfObj) => {
                                        const isLocked = lockedPos === halfObj.code;
                                        const isAvoided = avoided.includes(halfObj.code);
                                        const active = prefs.includes(halfObj.code);
                                        return (
                                          <button
                                            key={halfObj.code}
                                            type="button"
                                            title={halfObj.title}
                                            onClick={() => handleTapPos(halfObj.code)}
                                            className={`py-1.5 px-1 rounded-lg text-[10px] font-extrabold border transition whitespace-nowrap ${
                                              isAvoided
                                                ? 'bg-rose-500/25 text-rose-200 border-rose-400/70 line-through'
                                                : isLocked
                                                ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                                                : active
                                                ? 'bg-sky-500 text-slate-950 border-sky-400 shadow-sm'
                                                : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                                            }`}
                                          >
                                            {isAvoided ? `✕${halfObj.label}` : isLocked ? `🔒${halfObj.label}` : halfObj.label}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {PREFERRED_DEFENSE_POSITIONS.filter((posObj) => posObj.code !== 'P').map((posObj) => {
                                      const isLocked = lockedPos === posObj.code;
                                      const isAvoided = avoided.includes(posObj.code);
                                      const active = prefs.includes(posObj.code);
                                      return (
                                        <button
                                          key={posObj.code}
                                          type="button"
                                          onClick={() => handleTapPos(posObj.code)}
                                          className={`py-1.5 px-1.5 rounded-lg text-[10px] font-extrabold border transition ${
                                            isAvoided
                                              ? 'bg-rose-500/25 text-rose-200 border-rose-400/70 line-through'
                                              : isLocked
                                              ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                                              : active
                                              ? 'bg-sky-500 text-slate-950 border-sky-400 shadow-sm'
                                              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                                          }`}
                                        >
                                          {isAvoided ? `✕ ${posObj.label}` : isLocked ? `🔒 ${posObj.label}` : posObj.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })}
                  </div>
                )}

                {/* 친구 묶기 (같은 팀 그룹 + 고티어 중복 경고 배지) */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-200">
                      친구 묶기 (같은 팀 배정)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCreatingGroup((v) => !v);
                        setDraftGroupMemberIds([]);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold"
                    >
                      {isCreatingGroup ? '닫기' : '+ 그룹 묶기'}
                    </button>
                  </div>

                  {isCreatingGroup && (
                    <div className="bg-slate-900 border border-slate-700 rounded-xl p-2.5 space-y-2">
                      <div className="text-[11px] text-slate-400">
                        같은 팀에 묶을 출석 선수를 2명 이상 선택하세요:
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {state.players
                          .filter(
                            (p) =>
                              selectedAttendees.includes(p.id) &&
                              !friendGroups.some((g) => g.memberIds.includes(p.id))
                          )
                          .map((p) => {
                            const picked = draftGroupMemberIds.includes(p.id);
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() =>
                                  setDraftGroupMemberIds((prev) =>
                                    prev.includes(p.id)
                                      ? prev.filter((id) => id !== p.id)
                                      : [...prev, p.id]
                                  )
                                }
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                                  picked
                                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                    : 'bg-slate-950 text-slate-300 border-slate-700'
                                }`}
                              >
                                {p.name} ({p.tier})
                              </button>
                            );
                          })}
                      </div>
                      <button
                        type="button"
                        disabled={draftGroupMemberIds.length < 2}
                        onClick={() => {
                          setFriendGroups((prev) => [
                            ...prev,
                            {
                              id: `grp_${Date.now()}`,
                              label: `묶음 ${prev.length + 1}`,
                              memberIds: draftGroupMemberIds,
                            },
                          ]);
                          setDraftGroupMemberIds([]);
                          setIsCreatingGroup(false);
                          showToast('친구 그룹이 묶였습니다 (AI 배정 시 같은 팀 고정)', 'emerald');
                        }}
                        className={`w-full py-1.5 rounded-lg text-xs font-extrabold ${
                          draftGroupMemberIds.length < 2
                            ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            : 'bg-emerald-500 text-slate-950'
                        }`}
                      >
                        그룹 확정 ({draftGroupMemberIds.length}명)
                      </button>
                    </div>
                  )}

                  {friendGroups.length === 0 ? (
                    <div className="text-[11px] text-slate-500">
                      묶인 그룹이 없습니다. 친구끼리 같은 팀을 원하면 그룹을 추가하세요.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {friendGroups.map((grp) => {
                        const members = grp.memberIds
                          .map((id) => playerMap[id])
                          .filter(Boolean);
                        const sCount = members.filter((m) => m.tier === 'S').length;
                        const highTierCount = members.filter(
                          (m) => m.tier === 'S' || m.tier === 'A'
                        ).length;
                        const hasHighTierWarning = highTierCount >= 2;
                        return (
                          <div
                            key={grp.id}
                            className={`rounded-lg p-2 border space-y-1 ${
                              hasHighTierWarning
                                ? 'bg-amber-500/10 border-amber-500/50'
                                : 'bg-slate-900 border-slate-800'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="text-xs font-bold text-slate-100 truncate">
                                <span className="text-emerald-400 mr-1.5">{grp.label}</span>
                                {members.map((m) => `${m.name}(${m.tier})`).join(' · ')}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setFriendGroups((prev) => prev.filter((g) => g.id !== grp.id))
                                }
                                className="text-slate-400 hover:text-rose-400 shrink-0"
                                title="그룹 해제"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {hasHighTierWarning && (
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[10px] font-extrabold">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                {sCount >= 2
                                  ? `고티어 중복 경고: S티어 ${sCount}명 묶음 (밸런스 편중 주의)`
                                  : `고티어 중복 경고: S/A티어 ${highTierCount}명 묶음 (밸런스 편중 주의)`}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Primary CTA */}
                <button
                  type="button"
                  onClick={handleGenerateAiTeams}
                  disabled={isShuffling}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg transition active:scale-95"
                >
                  <Shuffle className={`w-4 h-4 ${isShuffling ? 'animate-spin' : ''}`} />
                  {isShuffling ? 'AI 전력 분석 중...' : 'AI 팀 생성 / 다시 섞기'}
                </button>

                {/* Add Players From Entire Roster Into AI Balancing */}
                <button
                  type="button"
                  onClick={() => {
                    setModalPickPlayerIds([]);
                    setAiModalSearch('');
                    setAiModalTeamFilter('all');
                    setShowAddFromAllModal(true);
                  }}
                  className="w-full py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-emerald-300 font-extrabold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <UserPlus className="w-4 h-4" />
                  전체 선수 중 추가하기
                </button>
              </div>

              {/* AI Result Cards */}
              {aiResult && (
                <div
                  className={`space-y-3 transition-opacity duration-300 ${
                    isShuffling ? 'opacity-40' : 'opacity-100'
                  }`}
                >
                  {/* Win Probability Balance Bar */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs font-extrabold">
                      <span className="text-emerald-400">A팀(초) {aiResult.probA}%</span>
                      <span className="text-[11px] text-slate-400">예상 승률 밸런스</span>
                      <span className="text-sky-400">B팀(말) {aiResult.probB}%</span>
                    </div>
                    <div className="h-3 rounded-full overflow-hidden bg-slate-800 flex">
                      <div
                        className="bg-emerald-500 transition-all duration-500"
                        style={{ width: `${aiResult.probA}%` }}
                      />
                      <div
                        className="bg-sky-500 transition-all duration-500"
                        style={{ width: `${aiResult.probB}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[10px] text-slate-400 leading-tight">
                        이름 터치: 팀 이동 · 배지 터치: 수비 맞교환
                      </span>
                      <button
                        type="button"
                        onClick={handleSwapAiTeamSides}
                        className="px-2.5 py-1 rounded-full bg-slate-950 hover:bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-extrabold flex items-center gap-1 shrink-0 transition active:scale-95"
                        title="초 공격(A팀)과 말 공격(B팀)을 맞바꿉니다"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        초·말 바꾸기
                      </button>
                    </div>
                    {swapPosTarget && (
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/40 text-[10px] text-sky-200 font-bold">
                        <span>
                          {swapPosTarget.teamKey}팀 보직 맞교환 중 — 바꿀 선수의 포지션 배지를 누르세요
                        </span>
                        <button
                          type="button"
                          onClick={() => setSwapPosTarget(null)}
                          className="text-slate-300 hover:text-white ml-2 shrink-0"
                        >
                          취소
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Side-by-Side Team Cards */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      { teamKey: 'A', label: 'A팀', data: aiResult.teamA, accent: 'text-emerald-400 border-emerald-500/30' },
                      { teamKey: 'B', label: 'B팀', data: aiResult.teamB, accent: 'text-sky-400 border-sky-500/30' },
                    ].map(({ teamKey, label, data, accent }) => (
                      <div
                        key={label}
                        className={`bg-slate-900 border ${accent.split(' ')[1]} rounded-2xl p-3 space-y-2`}
                      >
                        <div className="flex items-center justify-between">
                          <span className={`text-sm font-black ${accent.split(' ')[0]}`}>
                            {label}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {data.members.length}명
                          </span>
                        </div>
                        <div className="bg-slate-950 rounded-lg p-2 text-[10px] space-y-0.5 border border-slate-800">
                          <div
                            className={`font-bold truncate ${
                              data.starter ? 'text-amber-300' : 'text-rose-400'
                            }`}
                          >
                            선발: {data.starter ? data.starter.name : '선발 없음'}
                          </div>
                          <div className="text-slate-400">
                            평균 OPS <strong className="text-slate-200">{formatOps(data.avgOps)}</strong>
                          </div>
                          <div className="text-slate-400">
                            평균 ERA <strong className="text-slate-200">{formatDec2(data.avgEra)}</strong>
                          </div>
                          {data.tierCounts && (
                            <div className="text-[10px] text-slate-400">
                              티어{' '}
                              <span className="text-slate-200 font-bold">
                                {[
                                  ...['S', 'A', 'B', 'C']
                                    .filter((t) => data.tierCounts[t] > 0)
                                    .map((t) => `${t}${data.tierCounts[t]}`),
                                  ...(data.tierCounts.rookie > 0 ? [`신입${data.tierCounts.rookie}`] : []),
                                ].join('·')}
                              </span>
                            </div>
                          )}
                          {data.prefTotal > 0 && (
                            <div className="text-sky-300 font-bold">
                              희망 보직 반영 {data.prefMatched}/{data.prefTotal}명
                            </div>
                          )}
                        </div>
                        <div className="space-y-1">
                          {data.members.map((m, idx) => {
                            const info = data.assignedMap?.[m.id];
                            const dispPos = info?.pos || m.position;
                            const isSwapSelected =
                              swapPosTarget?.teamKey === teamKey && swapPosTarget?.playerId === m.id;
                            return (
                              <div
                                key={m.id}
                                className="w-full flex items-center justify-between text-[11px] px-1.5 py-1 rounded-lg bg-slate-950/60 border border-transparent hover:border-slate-700 gap-1 transition"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleMoveAiPlayer(m.id, teamKey)}
                                  title={`${teamKey === 'A' ? 'B팀' : 'A팀'}으로 이동`}
                                  className="flex items-center gap-1 min-w-0 flex-1 text-left py-0.5 hover:text-emerald-300 transition active:scale-[0.98]"
                                >
                                  <span className="truncate text-slate-200">
                                    <span className="text-slate-500 mr-0.5">{idx + 1}.</span>
                                    {m.name}
                                  </span>
                                  <span
                                    className={`text-[9px] font-black px-1 py-0.5 rounded shrink-0 leading-none ${
                                      m.isRookie
                                        ? 'bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-400/40'
                                        : m.tier === 'S'
                                        ? 'bg-amber-500/20 text-amber-300'
                                        : m.tier === 'A'
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : m.tier === 'B'
                                        ? 'bg-sky-500/20 text-sky-300'
                                        : 'bg-slate-800 text-slate-400'
                                    }`}
                                  >
                                    {m.isRookie ? '신입' : m.tier}
                                  </span>
                                </button>
                                <span className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleSwapAiPositions(teamKey, m.id)}
                                    title="포지션 맞교환"
                                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded transition ${
                                      isSwapSelected
                                        ? 'bg-sky-400 text-slate-950 ring-2 ring-sky-300'
                                        : info?.avoidedViolated
                                        ? 'bg-rose-500/25 text-rose-300 border border-rose-400/60'
                                        : info?.locked
                                        ? 'bg-amber-400/25 text-amber-300 border border-amber-400/50'
                                        : info?.hasPrefs && info?.matched
                                        ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                                        : info?.hasPrefs && !info?.matched
                                        ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                                        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                                    }`}
                                  >
                                    {info?.avoidedViolated ? `🚫${dispPos}` : info?.locked ? `🔒${dispPos}` : dispPos}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveAiPlayer(m.id, teamKey)}
                                    title={`${teamKey === 'A' ? 'B팀' : 'A팀'}으로 이동`}
                                    className="p-0.5 text-slate-500 hover:text-emerald-400 transition"
                                  >
                                    <ArrowLeftRight className="w-3 h-3" />
                                  </button>
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        {/* Bottom Tier Breakdown (S / A / B / C / 신입) */}
                        <div className="bg-slate-950/80 border border-slate-800/90 rounded-xl p-2 space-y-1">
                          <div className="text-[10px] font-extrabold text-slate-400">
                            등급별 분류
                          </div>
                          {[
                            { key: 'S', label: 'S', badge: 'bg-amber-500/20 text-amber-300', list: data.members.filter((m) => !m.isRookie && m.tier === 'S') },
                            { key: 'A', label: 'A', badge: 'bg-emerald-500/20 text-emerald-300', list: data.members.filter((m) => !m.isRookie && m.tier === 'A') },
                            { key: 'B', label: 'B', badge: 'bg-sky-500/20 text-sky-300', list: data.members.filter((m) => !m.isRookie && m.tier === 'B') },
                            { key: 'C', label: 'C', badge: 'bg-slate-800 text-slate-300', list: data.members.filter((m) => !m.isRookie && m.tier === 'C') },
                            { key: 'rookie', label: '신입', badge: 'bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-400/40', list: data.members.filter((m) => m.isRookie) },
                          ]
                            .filter((g) => g.list.length > 0)
                            .map((g) => (
                              <div key={g.key} className="flex items-start gap-1.5 text-[10px] leading-snug">
                                <span className={`px-1.5 py-0.5 rounded font-black shrink-0 ${g.badge}`}>
                                  {g.label} {g.list.length}
                                </span>
                                <span className="text-slate-300 break-keep">
                                  {g.list.map((m) => m.name).join(', ')}
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Share Lineup + Defensive Field Graphics CTA */}
                  <button
                    type="button"
                    onClick={openAiSharePreviewModal}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500/20 to-sky-500/20 hover:from-emerald-500/30 hover:to-sky-500/30 border border-emerald-400/40 text-emerald-200 font-extrabold text-xs flex items-center justify-center gap-2 transition active:scale-95"
                  >
                    <Share2 className="w-4 h-4 text-emerald-300" />
                    라인업 &amp; 수비 표지 이미지 공유 / 저장
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAiResult}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-rose-500/15 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    AI 팀 배정 결과 초기화
                  </button>
                </div>
              )}
            </>
          )}

          {/* ================= TAB 4: 전체 선수 목록 ================= */}
          {activeTab === 'roster' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-base font-black text-slate-50 truncate">전체 선수 목록</h2>
                  <span className="px-2 py-0.5 rounded-full bg-slate-800 text-emerald-300 text-xs font-bold shrink-0">
                    {state.players.length}명
                  </span>
                </div>
                {!isReadOnlyUser && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowSeasonStatsResetModal(true)}
                      className="px-2 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-extrabold text-[11px] flex items-center gap-1 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      기록 초기화
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          persistStateSafely(state);
                        } catch {
                          showToast('로컬 저장소 용량 제한으로 저장에 실패했습니다', 'rose');
                          return;
                        }
                        await saveToCloudNow(state, true);
                      }}
                      className="px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-emerald-500/40 text-emerald-300 font-extrabold text-[11px] whitespace-nowrap"
                    >
                      명단 저장
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddPlayerModal(true)}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-extrabold text-[11px] flex items-center gap-1 shadow whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      선수 추가
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Roster Search + JSON Backup Shortcut */}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  placeholder="닉네임 또는 포지션 검색..."
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  className="flex-1 bg-slate-900 border border-slate-800 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
                />
                {!isReadOnlyUser && (
                  <button
                    type="button"
                    onClick={() => setShowBackupModal(true)}
                    className="px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 text-[11px] font-extrabold flex items-center gap-1 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    백업/복원
                  </button>
                )}
              </div>

              {/* Team Filter Pills (전체 · 참여자 · 우리팀 · 상대팀) */}
              <div className="grid grid-cols-4 gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
                {[
                  { id: 'all', label: `전체 (${state.players.length})` },
                  { id: 'recorded', label: `참여자 (${state.players.filter(hasPlayerRecordedStats).length})` },
                  { id: 'our', label: `우리팀 (${state.players.filter((p) => p.team === 'our').length})` },
                  { id: 'opponent', label: `상대팀 (${state.players.filter((p) => p.team === 'opponent').length})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRosterTeamFilter(tab.id)}
                    className={`py-1.5 px-1 rounded-lg text-[10px] font-bold transition whitespace-nowrap ${
                      rosterTeamFilter === tab.id
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Roster Cards */}
              <div className="space-y-2">
                {state.players
                  .filter((p) => {
                    const matchTeam =
                      rosterTeamFilter === 'all'
                        ? true
                        : rosterTeamFilter === 'recorded'
                        ? hasPlayerRecordedStats(p)
                        : p.team === rosterTeamFilter;
                    const q = rosterSearch.trim().toLowerCase();
                    const matchSearch =
                      !q ||
                      p.name.toLowerCase().includes(q) ||
                      p.position.toLowerCase().includes(q);
                    return matchTeam && matchSearch;
                  })
                  .sort((a, b) => comparePlayerNamesKoFirst(a.name, b.name))
                  .map((p) => (
                    <div
                      key={p.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {renderAvatar(p, 'w-11 h-11 text-xs')}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-extrabold text-slate-50 truncate">
                              {p.name}
                            </span>
                            <span className="text-xs font-bold text-slate-400">
                              #{p.jerseyNumber}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 text-[10px] font-bold">
                              {p.position}
                            </span>
                            {!isReadOnlyUser && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-bold">
                                {p.tier}
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                p.team === 'our'
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : p.team === 'opponent'
                                  ? 'bg-amber-500/15 text-amber-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {p.team === 'our' ? '우리팀' : p.team === 'opponent' ? '상대팀' : '미배정'}
                            </span>
                            {p.isNew && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                신규
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            OPS{' '}
                            <strong className="text-slate-200">
                              {formatOps(p.batterStats.ops)}
                            </strong>{' '}
                            / ERA{' '}
                            <strong className="text-slate-200">
                              {formatEra(
                                p.pitcherStats.era,
                                p.pitcherRaw.pitchingOuts,
                                p.pitcherRaw.earnedRuns
                              )}
                            </strong>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isReadOnlyUser ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const nextRookie = !p.isRookie;
                                setState((prev) => ({
                                  ...prev,
                                  players: prev.players.map((x) =>
                                    x.id === p.id ? { ...x, isRookie: nextRookie } : x
                                  ),
                                }));
                                showToast(
                                  `${p.name} 선수가 ${nextRookie ? '신입으로 지정' : '신입 해제'}되었습니다`,
                                  'emerald'
                                );
                              }}
                              className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                                p.isRookie
                                  ? 'bg-fuchsia-500/20 border-fuchsia-400/60 text-fuchsia-300'
                                  : 'bg-slate-900 border-slate-700 text-slate-500 hover:text-slate-300'
                              }`}
                              title="신입 분류 켜기/끄기"
                            >
                              신입
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRosterPlayer(p);
                                setEditRosterForm({
                                  name: p.name,
                                  jerseyNumber: String(p.jerseyNumber ?? ''),
                                  position: p.position,
                                  throwsBats: p.throwsBats || '우투우타',
                                  tier: p.tier || 'B',
                                  team: p.team || 'unassigned',
                                });
                              }}
                              className="px-2 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold"
                            >
                              수정
                            </button>
                          </>
                        ) : (
                          p.isRookie && (
                            <span className="px-2 py-1 rounded-lg bg-fuchsia-500/15 border border-fuchsia-400/40 text-fuchsia-300 text-[10px] font-bold">
                              신입
                            </span>
                          )
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStatPlayerId(p.id);
                            setActiveTab('stats');
                          }}
                          className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold"
                        >
                          스탯
                        </button>
                        {!isReadOnlyUser && (
                          <button
                            type="button"
                            onClick={() => setDeletePlayerConfirm(p)}
                            aria-label={`${p.name} 삭제`}
                            className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </>
          )}

          {/* ================= TAB 5: 선수 스탯 ================= */}
          {activeTab === 'stats' && statPlayer && (
            <>
              {/* Separated Record Mode Toggle (포수 경기 | S존 기구) */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setStatZoneFilter('catcher')}
                  className={`py-2 rounded-xl text-xs font-black transition ${
                    statZoneFilter === 'catcher'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  포수 경기 기록
                </button>
                <button
                  type="button"
                  onClick={() => setStatZoneFilter('strikezone')}
                  className={`py-2 rounded-xl text-xs font-black transition ${
                    statZoneFilter === 'strikezone'
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  S존 기구 기록
                </button>
              </div>

              {/* Horizontal Scrollable Player Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {state.players.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedStatPlayerId(p.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border shrink-0 transition ${
                      p.id === statPlayer.id
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-900 text-slate-300 border-slate-800'
                    }`}
                  >
                    {p.name} #{p.jerseyNumber}
                  </button>
                ))}
              </div>

              {/* KBO-Style Profile Header Card */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {/* Editable Circular Profile Photo + Reset Button (Admin only) */}
                    <div className="relative shrink-0">
                      {!isReadOnlyUser ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setShowPhotoModal(true)}
                            className="relative group block"
                            title="프로필 사진 수정"
                          >
                            {renderAvatar(statPlayer, 'w-20 h-20 text-xl')}
                            <span className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-emerald-500 text-slate-950 border-2 border-slate-900 flex items-center justify-center shadow">
                              <Camera className="w-3.5 h-3.5" />
                            </span>
                          </button>
                          {statPlayer.avatarUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setState((prev) => ({
                                  ...prev,
                                  players: prev.players.map((p) =>
                                    p.id === statPlayer.id ? { ...p, avatarUrl: null } : p
                                  ),
                                }));
                                showToast('프로필 사진이 초기화되었습니다', 'emerald');
                              }}
                              className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-slate-800 hover:bg-rose-500 text-slate-300 hover:text-white border-2 border-slate-900 flex items-center justify-center shadow transition active:scale-95"
                              title="프로필 사진 초기화"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                        </>
                      ) : (
                        renderAvatar(statPlayer, 'w-20 h-20 text-xl')
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-xl font-black text-slate-50 truncate">
                          {statPlayer.name} #{statPlayer.jerseyNumber}
                        </h2>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 leading-snug">
                        {`${POSITION_KO[statPlayer.position] || statPlayer.position} | 도계 야구 미니게임`}
                      </p>
                      <div className="flex items-center gap-1.5 mt-2">
                        <span className="px-2 py-0.5 rounded-md bg-slate-800 text-emerald-300 text-[10px] font-bold">
                          {POSITION_KO[statPlayer.position] || statPlayer.position}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 text-[10px] font-bold">
                          {statPlayer.throwsBats}
                        </span>
                        {!isReadOnlyUser && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[10px] font-bold">
                            티어 {statPlayer.tier}
                            {statPlayer.autoTierActive && statPlayer.autoTierScore !== null
                              ? ` · 자동 ${statPlayer.autoTierScore}점`
                              : ' · 수동'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowShareCardModal(true)}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 shrink-0"
                    title="스탯 카드 공유"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Pill-Shaped Segmented Toggle (타자 | 투수) */}
                <div className="flex justify-center">
                  <div className="rounded-full border border-slate-700 p-0.5 inline-flex bg-slate-950">
                    <button
                      type="button"
                      onClick={() => setStatViewMode('batter')}
                      className={`px-6 py-1.5 rounded-full text-xs font-extrabold transition ${
                        statViewMode === 'batter'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      타자
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatViewMode('pitcher')}
                      className={`px-6 py-1.5 rounded-full text-xs font-extrabold transition ${
                        statViewMode === 'pitcher'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      투수
                    </button>
                  </div>
                </div>

                {/* 3x3 Stat Summary Grid */}
                {statViewMode === 'batter' ? (
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: '타율', value: formatAvg(activeStatBatter.avg), accent: true },
                      { label: '출루율', value: formatAvg(activeStatBatter.obp) },
                      { label: 'OPS', value: formatOps(activeStatBatter.ops), accent: true },
                      { label: '안타수', value: String(activeStatBatter.hits) },
                      { label: '홈런', value: String(activeStatBatter.hr) },
                      { label: '도루', value: String(activeStatBatter.sb) },
                      { label: '타점', value: String(activeStatBatter.rbi) },
                      { label: '득점', value: String(activeStatBatter.runs) },
                      { label: 'WAR', value: formatDec2(activeStatBatter.war), accent: true },
                    ].map((cell) => (
                      <div
                        key={cell.label}
                        className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-center"
                      >
                        <div className="text-[11px] text-slate-400 font-semibold">{cell.label}</div>
                        <div
                          className={`text-lg font-black mt-1 ${
                            cell.accent ? 'text-emerald-400' : 'text-slate-50'
                          }`}
                        >
                          {cell.value}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      {
                        label: 'ERA',
                        value: formatEra(
                          activeStatPitcher.era,
                          activeStatPitcherRaw.pitchingOuts,
                          activeStatPitcherRaw.earnedRuns
                        ),
                        accent: true,
                      },
                      {
                        label: '승-패',
                        value: `${activeStatPitcher.wins}-${activeStatPitcher.losses}`,
                      },
                      { label: '이닝수', value: activeStatPitcher.ip, accent: true },
                      { label: '탈삼진수', value: String(activeStatPitcher.so) },
                      { label: '볼넷수', value: String(activeStatPitcher.bb) },
                      { label: '피OPS', value: formatOps(activeStatPitcher.oppOps) },
                      { label: 'WHIP', value: formatDec2(activeStatPitcher.whip), accent: true },
                      { label: 'K/9', value: formatDec2(activeStatPitcher.k9) },
                      { label: 'BB/9', value: formatDec2(activeStatPitcher.bb9) },
                      { label: '홀드', value: String(activeStatPitcher.holds || 0) },
                      { label: '세이브', value: String(activeStatPitcher.saves || 0), accent: true },
                      { label: '자책점', value: String(activeStatPitcher.er || 0) },
                    ].map((cell) => (
                      <div
                        key={cell.label}
                        className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-center"
                      >
                        <div className="text-[11px] text-slate-400 font-semibold">{cell.label}</div>
                        <div
                          className={`text-lg font-black mt-1 ${
                            cell.accent ? 'text-emerald-400' : 'text-slate-50'
                          }`}
                        >
                          {cell.value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Batter vs Pitcher Head-to-Head Matchup Card (투타 맞대결 전적 보기) */}
              {(() => {
                const asBatterList = headToHeadStats.allPairs
                  .filter((p) => p.batterId === statPlayer.id)
                  .sort((a, b) => b.pa - a.pa || b.ops - a.ops);
                const asPitcherList = headToHeadStats.allPairs
                  .filter((p) => p.pitcherId === statPlayer.id)
                  .sort((a, b) => b.pa - a.pa || a.ops - b.ops);

                const effectiveBatterId = matchupBatterId || statPlayer.id;
                const defaultOppPitcherId =
                  asBatterList[0]?.pitcherId ||
                  state.players.find((p) => p.id !== effectiveBatterId)?.id ||
                  '';
                const effectivePitcherId = matchupPitcherId || defaultOppPitcherId;
                const rawDirect = headToHeadStats.pairMap[`${effectiveBatterId}__${effectivePitcherId}`];
                const directRecord = rawDirect ? headToHeadStats.finalize(rawDirect) : null;

                return (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowMatchupPanel((v) => !v)}
                      className="w-full flex items-center justify-between gap-2 text-left"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="text-xs font-black text-slate-100 truncate">
                          투타 맞대결 전적 보기
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-950 border border-slate-800 text-[10px] font-bold text-sky-300 shrink-0">
                          타자 {asBatterList.length} · 투수 {asPitcherList.length}
                        </span>
                      </div>
                      <span className="text-[11px] font-extrabold text-emerald-400 shrink-0">
                        {showMatchupPanel ? '접기 ▲' : '열기 ▼'}
                      </span>
                    </button>

                    {showMatchupPanel && (
                      <div className="space-y-2.5 pt-1 border-t border-slate-800/80">
                        {/* 3-way sub-tabs */}
                        <div className="grid grid-cols-3 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-[11px] font-extrabold">
                          <button
                            type="button"
                            onClick={() => setMatchupRoleTab('asBatter')}
                            className={`py-1.5 rounded-lg transition ${
                              matchupRoleTab === 'asBatter'
                                ? 'bg-emerald-500 text-slate-950'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            타자 기준 ({asBatterList.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setMatchupRoleTab('asPitcher')}
                            className={`py-1.5 rounded-lg transition ${
                              matchupRoleTab === 'asPitcher'
                                ? 'bg-sky-500 text-slate-950'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            투수 기준 ({asPitcherList.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMatchupRoleTab('direct');
                              if (!matchupBatterId) setMatchupBatterId(statPlayer.id);
                              if (!matchupPitcherId && defaultOppPitcherId) {
                                setMatchupPitcherId(defaultOppPitcherId);
                              }
                            }}
                            className={`py-1.5 rounded-lg transition ${
                              matchupRoleTab === 'direct'
                                ? 'bg-amber-400 text-slate-950'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            1:1 직접 비교
                          </button>
                        </div>

                        {matchupRoleTab === 'asBatter' && (
                          asBatterList.length === 0 ? (
                            <div className="text-[11px] text-slate-500 text-center py-4 bg-slate-950/60 rounded-xl border border-slate-800/60">
                              {statPlayer.name} 선수의 투수 상대 타격 기록이 아직 없습니다.
                            </div>
                          ) : (
                            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                              {asBatterList.map((rec) => {
                                const opp = playerMap[rec.pitcherId];
                                const isStrong = rec.pa >= 2 && (rec.avg >= 0.35 || rec.ops >= 0.9);
                                const isWeak = rec.pa >= 2 && rec.ab >= 2 && rec.hits === 0;
                                return (
                                  <button
                                    key={rec.pitcherId}
                                    type="button"
                                    onClick={() => {
                                      setMatchupBatterId(statPlayer.id);
                                      setMatchupPitcherId(rec.pitcherId);
                                      setMatchupRoleTab('direct');
                                    }}
                                    className="w-full text-left bg-slate-950 hover:bg-slate-900 border border-slate-800 rounded-xl p-2.5 transition"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[10px] font-bold text-slate-500">vs</span>
                                        <span className="text-xs font-extrabold text-slate-100 truncate">
                                          {opp?.name || '투수'}
                                        </span>
                                        {isStrong && (
                                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-black shrink-0">
                                            강세
                                          </span>
                                        )}
                                        {isWeak && (
                                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-black shrink-0">
                                            천적
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                        <span className="text-xs font-black text-emerald-400">
                                          {formatAvg(rec.avg)}
                                        </span>
                                        <span className="text-[10px] font-bold text-slate-400">
                                          OPS {formatOps(rec.ops)}
                                        </span>
                                      </div>
                                    </div>
                                    <div className="text-[10px] text-slate-400 mt-1 flex flex-wrap gap-x-2 gap-y-0.5 tabular-nums">
                                      <span>{rec.pa}타석 {rec.ab}타수 {rec.hits}안타</span>
                                      {rec.hr > 0 && <span className="text-amber-300 font-bold">{rec.hr}홈런</span>}
                                      {rec.rbi > 0 && <span className="text-emerald-300">{rec.rbi}타점</span>}
                                      {rec.bb + rec.hbp > 0 && <span>{rec.bb + rec.hbp}사사구</span>}
                                      {rec.so > 0 && <span className="text-rose-300">{rec.so}삼진</span>}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )
                        )}

                        {matchupRoleTab === 'asPitcher' && (
                          asPitcherList.length === 0 ? (
                            <div className="text-[11px] text-slate-500 text-center py-4 bg-slate-950/60 rounded-xl border border-slate-800/60">
                              {statPlayer.name} 선수의 투수 맞대결 기록이 아직 없습니다.
                            </div>
                          ) : (
                            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                              {asPitcherList.map((rec) => {
                                const opp = playerMap[rec.batterId];
                                const isDominant = rec.pa >= 2 && rec.ab >= 2 && rec.hits === 0;
                                const isTough = rec.pa >= 2 && (rec.avg >= 0.35 || rec.ops >= 0.9);
                                return (
                                  <button
                                    key={rec.batterId}
                                    type="button"
                                    onClick={() => {
                                      setMatchupBatterId(rec.batterId);
                                      setMatchupPitcherId(statPlayer.id);
                                      setMatchupRoleTab('direct');
                                    }}
                                    className="w-full text-left bg-slate-950 hover:bg-slate-900 border border-slate-800 rounded-xl p-2.5 transition"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[10px] font-bold text-slate-500">vs</span>
                                        <span className="text-xs font-extrabold text-slate-100 truncate">
                                          {opp?.name || '타자'}
                                        </span>
                                        {isDominant && (
                                          <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[9px] font-black shrink-0">
                                            압도
                                          </span>
                                        )}
                                        {isTough && (
                                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-black shrink-0">
                                            약세
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                        <span className="text-xs font-black text-sky-400">
                                          피{formatAvg(rec.avg)}
                                        </span>
                                        <span className="text-[10px] font-bold text-slate-400">
                                          피OPS {formatOps(rec.ops)}
                                        </span>
                                      </div>
                                    </div>
                                    <div className="text-[10px] text-slate-400 mt-1 flex flex-wrap gap-x-2 gap-y-0.5 tabular-nums">
                                      <span>{rec.pa}타석 {rec.ab}타수 {rec.hits}피안타</span>
                                      {rec.hr > 0 && <span className="text-rose-300 font-bold">{rec.hr}피홈런</span>}
                                      {rec.bb + rec.hbp > 0 && <span>{rec.bb + rec.hbp}사사구</span>}
                                      {rec.so > 0 && <span className="text-sky-300 font-bold">{rec.so}탈삼진</span>}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )
                        )}

                        {matchupRoleTab === 'direct' && (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] font-bold text-emerald-400 mb-1">
                                  타자 선택
                                </label>
                                <select
                                  value={effectiveBatterId}
                                  onChange={(e) => setMatchupBatterId(e.target.value)}
                                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-bold text-slate-100"
                                >
                                  {state.players.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} (#{p.jerseyNumber})
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-sky-400 mb-1">
                                  투수 선택
                                </label>
                                <select
                                  value={effectivePitcherId}
                                  onChange={(e) => setMatchupPitcherId(e.target.value)}
                                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-bold text-slate-100"
                                >
                                  {state.players.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} (#{p.jerseyNumber})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            {!directRecord ? (
                              <div className="text-[11px] text-slate-500 text-center py-4 bg-slate-950/60 rounded-xl border border-slate-800/60">
                                선택한 두 선수의 맞대결 기록이 아직 없습니다.
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums">
                                  {[
                                    { label: '타율', value: formatAvg(directRecord.avg), accent: true },
                                    { label: 'OPS', value: formatOps(directRecord.ops), accent: true },
                                    { label: '안타/타수', value: `${directRecord.hits}/${directRecord.ab}` },
                                    { label: '삼진/사사구', value: `${directRecord.so}/${directRecord.bb + directRecord.hbp}` },
                                  ].map((c) => (
                                    <div
                                      key={c.label}
                                      className="bg-slate-950 border border-slate-800 rounded-xl py-2 px-1"
                                    >
                                      <div className="text-[9px] text-slate-400 font-bold">{c.label}</div>
                                      <div
                                        className={`text-sm font-black mt-0.5 ${
                                          c.accent ? 'text-emerald-400' : 'text-slate-100'
                                        }`}
                                      >
                                        {c.value}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2 space-y-1 max-h-36 overflow-y-auto">
                                  <div className="text-[10px] font-bold text-slate-400">
                                    최근 맞대결 이력 ({directRecord.logs.length}타석)
                                  </div>
                                  {directRecord.logs.slice(0, 12).map((lg, i) => (
                                    <div
                                      key={i}
                                      className="flex items-center justify-between text-[10px] py-0.5 border-t border-slate-800/60 first:border-t-0"
                                    >
                                      <span className="text-slate-400 truncate pr-2">
                                        {lg.gameLabel} · {lg.timestamp}
                                      </span>
                                      <span
                                        className={`font-extrabold shrink-0 ${
                                          ['1루타', '2루타', '3루타', '홈런'].includes(lg.result)
                                            ? 'text-emerald-400'
                                            : ['볼넷', '사구(몸맞는공)'].includes(lg.result)
                                            ? 'text-sky-300'
                                            : 'text-rose-300'
                                        }`}
                                      >
                                        {lg.result}
                                        {lg.rbi > 0 ? ` (${lg.rbi}타점)` : ''}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Compact Season Ranking Box inside Tab 5 (타율왕, 출루왕, OPS왕, 평균자책점왕, 다승왕, 이닝왕) */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-xs font-black text-slate-100">
                      시즌 랭킹 ({statZoneFilter === 'strikezone' ? 'S존 기구' : '포수 경기'})
                    </span>
                  </div>
                  <div className="inline-flex rounded-full bg-slate-950 border border-slate-800 p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setRankingSource('all')}
                      className={`px-2 py-0.5 rounded-full font-bold transition ${
                        rankingSource === 'all'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400'
                      }`}
                    >
                      전체 누적
                    </button>
                    <button
                      type="button"
                      onClick={() => setRankingSource('completed')}
                      className={`px-2 py-0.5 rounded-full font-bold transition ${
                        rankingSource === 'completed'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400'
                      }`}
                    >
                      완료 경기 ({filteredCompletedGames.length})
                    </button>
                  </div>
                </div>

                <div className="text-[10px] text-slate-400">
                  규정 타석 {QUALIFIED_MIN_PA}타석 이상 (타율·출루·OPS) · 규정 이닝 3이닝 이상 (ERA)
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {seasonTitleLeaders.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      disabled={!item.leader}
                      onClick={() => {
                        if (item.leader) setSelectedStatPlayerId(item.leader.player.id);
                      }}
                      className={`bg-slate-950 border border-slate-800 rounded-xl p-2 text-center transition ${
                        item.leader ? 'hover:border-emerald-500/50 cursor-pointer' : 'opacity-60 cursor-default'
                      }`}
                    >
                      <div className="text-[10px] font-bold text-slate-400 truncate">
                        {item.title}
                      </div>
                      <div className={`text-sm font-black mt-0.5 tabular-nums ${item.accent}`}>
                        {item.value}
                      </div>
                      <div className="text-[10px] font-semibold text-slate-200 truncate mt-0.5">
                        {item.leader ? item.leader.player.name : '기록 없음'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </main>

        {/* Floating Glassmorphism Capsule Bottom Navigation Bar (5 Tabs, Light & Dark) */}
        <nav
          className="statlog-glass-nav fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-24px)] max-w-[402px] z-30 rounded-full p-1.5 flex items-center justify-between gap-1.5 transition-all"
          style={
            isLightTheme
              ? {
                  background:
                    'linear-gradient(135deg, rgba(255, 255, 255, 0.62) 0%, rgba(235, 245, 255, 0.46) 100%)',
                  backdropFilter: 'blur(24px) saturate(190%)',
                  WebkitBackdropFilter: 'blur(24px) saturate(190%)',
                  border: '1px solid rgba(255, 255, 255, 0.82)',
                  boxShadow:
                    'inset 0 1.5px 1px rgba(255, 255, 255, 0.95), inset 0 -1px 1px rgba(14, 116, 232, 0.08), 0 12px 32px rgba(14, 65, 130, 0.16)',
                }
              : {
                  background:
                    'linear-gradient(135deg, rgba(38, 44, 52, 0.56) 0%, rgba(18, 22, 28, 0.44) 100%)',
                  backdropFilter: 'blur(24px) saturate(190%)',
                  WebkitBackdropFilter: 'blur(24px) saturate(190%)',
                  border: '1px solid rgba(255, 255, 255, 0.22)',
                  boxShadow:
                    'inset 0 1px 1px rgba(255, 255, 255, 0.32), inset 0 -1px 1px rgba(255, 255, 255, 0.06), 0 12px 34px rgba(0, 0, 0, 0.65)',
                }
          }
        >
          {[
            { id: 'record', label: '경기', fullLabel: '경기 기록', icon: Activity, adminOnly: true },
            { id: 'review', label: '경기 기록', fullLabel: '경기 기록', icon: ClipboardList },
            { id: 'ai', label: 'AI팀', fullLabel: 'AI 팀 배정', icon: Sparkles, adminOnly: true },
            { id: 'roster', label: '명단', fullLabel: '전체 선수 목록', icon: Users },
            { id: 'stats', label: '스탯', fullLabel: '선수 스탯', icon: BarChart3 },
          ]
            .filter((tab) => !isReadOnlyUser || !tab.adminOnly)
            .map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const pendingCount =
              tab.id === 'review'
                ? (state.softWarnings || []).filter((w) => w.status === 'pending').length
                : 0;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.fullLabel}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex items-center justify-center gap-1.5 rounded-full transition-all duration-200 active:scale-95 ${
                  active
                    ? 'flex-1 h-11 px-3.5 font-black text-xs text-white'
                    : isLightTheme
                    ? 'w-11 h-11 bg-white/35 hover:bg-white/65 border border-white/50 text-[#1e293b]'
                    : 'w-11 h-11 bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] text-white/90'
                }`}
                style={
                  active
                    ? {
                        background: isLightTheme
                          ? 'linear-gradient(135deg, rgba(33, 142, 255, 0.92) 0%, rgba(14, 116, 232, 0.88) 100%)'
                          : 'linear-gradient(135deg, rgba(24, 226, 153, 0.92) 0%, rgba(16, 185, 129, 0.85) 100%)',
                        boxShadow: isLightTheme
                          ? 'inset 0 1px 1px rgba(255, 255, 255, 0.45), 0 4px 14px rgba(33, 142, 255, 0.35)'
                          : 'inset 0 1px 1px rgba(255, 255, 255, 0.42), 0 4px 16px rgba(24, 226, 153, 0.36)',
                        color: '#ffffff',
                      }
                    : undefined
                }
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {active && <span className="whitespace-nowrap">{tab.label}</span>}
                {pendingCount > 0 && (
                  <span className="absolute -top-1 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-slate-950 text-[9px] font-black flex items-center justify-center shadow">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* ================= MODALS ================= */}

        {/* Admin Password Modal */}
        {showAdminLoginModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
            <div className="w-full max-w-[360px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3.5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-50 flex items-center gap-1.5">
                  {isAdminUnlocked ? (
                    <Unlock className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Lock className="w-4 h-4 text-amber-400" />
                  )}
                  {isAdminUnlocked ? '관리자 모드 활성화됨' : '관리자 잠금 해제'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAdminLoginModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {isAdminUnlocked ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-300 leading-relaxed">
                    현재 이 기기에서 모든 기록 수정과 DB 저장이 허용되어 있습니다. 공용 기기에서 사용을 마쳤다면 다시 잠그세요.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAdminLoginModal(false)}
                      className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs"
                    >
                      유지하기
                    </button>
                    <button
                      type="button"
                      onClick={handleAdminLockOut}
                      className="py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 font-extrabold text-xs"
                    >
                      읽기 전용으로 잠그기
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleAdminUnlockSubmit} className="space-y-3">
                  <p className="text-xs text-slate-400 leading-relaxed">
                    외부 조작 방지를 위해 서버 저장이 잠겨 있습니다. Vercel에 설정한 관리자 비밀번호를 입력해 주세요.
                  </p>
                  <input
                    type="password"
                    autoFocus
                    placeholder="관리자 비밀번호 입력"
                    value={adminPwInput}
                    onChange={(e) => setAdminPwInput(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none"
                  />
                  {adminAuthError && (
                    <div className="text-[11px] font-bold text-rose-400">{adminAuthError}</div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAdminLoginModal(false)}
                      className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
                    >
                      취소
                    </button>
                    <button
                      type="submit"
                      disabled={adminAuthLoading}
                      className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs disabled:opacity-60"
                    >
                      {adminAuthLoading ? '확인 중...' : '잠금 해제'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Game Over / Walk-Off Modal */}
        {gameOverModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[360px] bg-slate-900 border border-emerald-500 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/20 border border-emerald-400 flex items-center justify-center">
                <Trophy className="w-8 h-8 text-emerald-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-2xl font-black text-emerald-400">{gameOverModal.title}</h3>
                <p className="text-xs text-slate-400">{gameOverModal.inningText} 최종 스코어</p>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-2xl py-3 px-4 text-lg font-black">
                우리팀 {gameOverModal.awayScore} : {gameOverModal.homeScore} 상대팀
              </div>
              {gameOverModal.decision && (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-[11px] text-left space-y-1">
                  <div className="font-bold text-emerald-300">
                    승: {playerMap[gameOverModal.decision.winning_pitcher_id]?.name || '없음'} · 패:{' '}
                    {playerMap[gameOverModal.decision.losing_pitcher_id]?.name || '없음'}
                    {gameOverModal.decision.save_pitcher_id
                      ? ` · 세이브: ${playerMap[gameOverModal.decision.save_pitcher_id]?.name || ''}`
                      : ''}
                  </div>
                  <div className="text-slate-400 leading-snug">{gameOverModal.decision.reason_log}</div>
                </div>
              )}
              <p className="text-xs text-slate-400 leading-relaxed">
                모든 선수의 누적 기록이 저장되었으며, 새 경기를 위해 보드가 1회초(0-0)로 자동 초기화되었습니다.
              </p>
              <div className="space-y-2">
                {gameOverModal.completedGame && (
                  <button
                    type="button"
                    onClick={() => {
                      const g = gameOverModal.completedGame;
                      setGameOverModal(null);
                      handleOpenGameSummaryShare(g);
                    }}
                    className="w-full py-2.5 rounded-xl bg-slate-950 hover:bg-emerald-500/15 border border-emerald-500/50 text-emerald-300 font-extrabold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    <Share2 className="w-4 h-4" />
                    경기 결과 요약 카드 공유 / 저장
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setGameOverModal(null)}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-sm"
                >
                  확인
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Game Summary Card Share Modal */}
        {gameSummaryShareGame && gameSummaryImageUrl && (
          <div className="fixed inset-0 z-50 bg-slate-950/90 flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-[400px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3 shadow-2xl max-h-[90vh] flex flex-col">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-50 flex items-center gap-1.5">
                  <Trophy className="w-4 h-4 text-emerald-400" />
                  경기 결과 요약 카드
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setGameSummaryShareGame(null);
                    setGameSummaryImageUrl('');
                  }}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto rounded-xl bg-slate-950 border border-slate-800 p-2">
                <img
                  src={gameSummaryImageUrl}
                  alt="경기 결과 요약 카드"
                  className="w-full h-auto rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadGameSummaryImage}
                  className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-extrabold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <Download className="w-4 h-4" />
                  이미지 저장
                </button>
                <button
                  type="button"
                  onClick={handleShareGameSummaryImage}
                  className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <Share2 className="w-4 h-4" />
                  공유하기
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Start Game Inning Selector Modal (5이닝 vs 7이닝) */}
        {showStartGameModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
            <div className="w-full max-w-[380px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3.5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-50 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-emerald-400" />
                  경기 시작 설정
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowStartGameModal(false);
                    setStartGameFromAi(false);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                진행할 경기의 정규 이닝을 선택하세요. 기존 선수의 시즌 누적 스탯은 유지되며 새 경기가 1회초 0-0으로 시작됩니다.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedStartInnings(5)}
                  className={`p-3 rounded-xl border text-left transition ${
                    selectedStartInnings === 5
                      ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200 shadow'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-sm font-black">5이닝 경기</div>
                  <div className="text-[11px] text-slate-400 mt-1">연장 최대 7회까지</div>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStartInnings(7)}
                  className={`p-3 rounded-xl border text-left transition ${
                    selectedStartInnings === 7
                      ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200 shadow'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-sm font-black">7이닝 경기</div>
                  <div className="text-[11px] text-slate-400 mt-1">연장 없음 (7회 종료)</div>
                </button>
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-300">경기 방식 (기록 분리)</div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedStartZoneMode('catcher')}
                    className={`p-3 rounded-xl border text-left transition ${
                      selectedStartZoneMode === 'catcher'
                        ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200 shadow'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-sm font-black">포수 경기</div>
                    <div className="text-[11px] text-slate-400 mt-1">일반 포수 기록</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStartZoneMode('strikezone')}
                    className={`p-3 rounded-xl border text-left transition ${
                      selectedStartZoneMode === 'strikezone'
                        ? 'bg-amber-500/15 border-amber-400 text-amber-200 shadow'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-sm font-black">S존 기구</div>
                    <div className="text-[11px] text-slate-400 mt-1">별도 분리 기록</div>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowStartGameModal(false);
                    setStartGameFromAi(false);
                  }}
                  className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={() => handleStartConfiguredGame(selectedStartInnings, selectedStartZoneMode)}
                  className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs shadow"
                >
                  {selectedStartZoneMode === 'strikezone' ? 'S존 ' : ''}{selectedStartInnings}이닝 시작
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Situational Runner Extra-Base Scoring Confirmation Modal */}
        {runnerAdvancePrompt && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
            <div className="w-full max-w-[360px] bg-slate-900 border border-emerald-500/40 rounded-2xl p-4 space-y-3.5 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-black text-emerald-300">
                  {runnerAdvancePrompt.playType} · 주자 진루 확인
                </span>
                <button
                  type="button"
                  onClick={() => setRunnerAdvancePrompt(null)}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-50">
                  {runnerAdvancePrompt.baseKey === 'second'
                    ? '2루주자가 득점했습니까?'
                    : '1루 주자가 득점했습니까?'}
                </h3>
                <p className="text-xs text-slate-400">
                  주자({runnerAdvancePrompt.runnerName})가 홈까지 들어왔다면 &apos;예&apos;를, 3루에 멈췄다면 &apos;아니오&apos;를 선택하세요.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const { playType, baseKey } = runnerAdvancePrompt;
                    setRunnerAdvancePrompt(null);
                    recordPlay(playType, undefined, { extraScoreFromBase: baseKey });
                  }}
                  className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs shadow active:scale-95 transition"
                >
                  예 (홈 득점)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { playType } = runnerAdvancePrompt;
                    setRunnerAdvancePrompt(null);
                    recordPlay(playType, undefined, { extraScoreFromBase: null });
                  }}
                  className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-extrabold text-xs active:scale-95 transition"
                >
                  아니오 (3루 진루)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pitcher Change Modal */}
        {showPitcherModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-[400px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-50">
                  투수 교체 ({defendingTeam === 'our' ? '우리팀 수비' : '상대팀 수비'})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowPitcherModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                각 투수별 투구수가 개별 저장되며, 교체 시 선택한 투수의 현재 투구수로 자동 전환됩니다. 기존 루상 주자의 책임투수는 그대로 유지됩니다.
              </p>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {(() => {
                  const teamPitchers = state.players.filter((p) => p.team === defendingTeam);
                  const candidates = teamPitchers.length > 0 ? teamPitchers : state.players;
                  return [...candidates]
                    .sort((a, b) => {
                      const eligDiff = Number(b.pitcherEligible) - Number(a.pitcherEligible);
                      if (eligDiff !== 0) return eligDiff;
                      return comparePlayerNamesKoFirst(a.name, b.name);
                    })
                    .map((p) => {
                      const isActive = p.id === activePitcher?.id;
                      const pCount = state.pitcherPitchCounts?.[p.id] ?? 0;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectNewPitcher(p.id)}
                          className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-left transition ${
                            isActive
                              ? 'bg-emerald-500/15 border-emerald-500/50'
                              : 'bg-slate-950 border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-bold text-slate-100">
                              {p.name} #{p.jerseyNumber}{' '}
                              {p.pitcherEligible && (
                                <span className="text-[10px] text-amber-300 ml-1">투수 가능</span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              오늘 투구수 <strong className="text-sky-300">{pCount}구</strong> · ERA{' '}
                              {formatEra(
                                p.pitcherStats.era,
                                p.pitcherRaw.pitchingOuts,
                                p.pitcherRaw.earnedRuns
                              )}{' '}
                              · IP {p.pitcherStats.ip}
                            </div>
                          </div>
                          {isActive && (
                            <span className="text-[10px] font-bold text-emerald-400">등판 중</span>
                          )}
                        </button>
                      );
                    });
                })()}
              </div>
            </div>
          </div>
        )}

        {/* Unified Lineup Editor Modal */}
        {showLineupModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-end sm:items-center justify-center p-2">
            <div className="w-full max-w-[410px] max-h-[88vh] bg-slate-900 border border-slate-700 rounded-2xl flex flex-col overflow-hidden">
              {/* Header */}
              <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-50">라인업 편집</h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowLineupModal(false);
                    setPinchStep(0);
                    setShowQuickAddInLineup(false);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Team Switcher */}
              <div className="p-3 pb-0 space-y-2.5">
                <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setLineupModalTeam('our');
                      setPinchStep(0);
                    }}
                    className={`py-2 rounded-lg text-xs font-extrabold transition ${
                      lineupModalTeam === 'our'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    우리팀 라인업
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLineupModalTeam('opponent');
                      setPinchStep(0);
                    }}
                    className={`py-2 rounded-lg text-xs font-extrabold transition ${
                      lineupModalTeam === 'opponent'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    상대 라인업
                  </button>
                </div>

                {/* Top Action Buttons: Quick Add & Pinch Hitter */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setShowQuickAddInLineup((v) => !v)}
                    className="py-2 px-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-extrabold flex items-center justify-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    + 신규 선수 빠른 추가
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPinchStep(pinchStep === 0 ? 1 : 0);
                      setPinchTargetSlotIdx(null);
                    }}
                    className={`py-2 px-2.5 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1 ${
                      pinchStep > 0
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    }`}
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    대타 {pinchStep > 0 ? '(취소)' : ''}
                  </button>
                </div>

                {/* Quick Add Inline Form */}
                {showQuickAddInLineup && (
                  <form
                    onSubmit={handleQuickAddPlayerInLineup}
                    className="bg-slate-950 border border-emerald-500/40 rounded-xl p-2.5 space-y-2"
                  >
                    <div className="text-[11px] font-bold text-emerald-300">
                      신규 선수 빠른 추가 (모든 스탯 0 초기화 · 맨 아래 타순 자동 배정)
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        required
                        placeholder="이름"
                        value={quickAddForm.name}
                        onChange={(e) =>
                          setQuickAddForm((f) => ({ ...f, name: e.target.value }))
                        }
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                      />
                      <input
                        type="number"
                        placeholder="등번호"
                        value={quickAddForm.jerseyNumber}
                        onChange={(e) =>
                          setQuickAddForm((f) => ({ ...f, jerseyNumber: e.target.value }))
                        }
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                      />
                      <select
                        value={quickAddForm.position}
                        onChange={(e) =>
                          setQuickAddForm((f) => ({ ...f, position: e.target.value }))
                        }
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                      >
                        {VALID_POSITIONS.map((pos) => (
                          <option key={pos} value={pos}>
                            {pos}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="w-full py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-extrabold text-xs"
                    >
                      등록 및 라인업 추가
                    </button>
                  </form>
                )}

                {/* Pinch Hitter 3-Step Flow Banner */}
                {pinchStep === 1 && (
                  <div className="bg-amber-500/15 border border-amber-500 rounded-xl p-2.5 text-xs text-amber-200 font-bold">
                    1단계: 교체할 현재 타순의 선수를 아래 목록에서 선택하세요.
                  </div>
                )}
                {pinchStep === 2 && pinchTargetSlotIdx !== null && (
                  <div className="bg-amber-500/15 border border-amber-500 rounded-xl p-3 space-y-2">
                    <div className="text-xs font-extrabold text-amber-200">
                      {pinchTargetSlotIdx + 1}번 타자 (
                      {playerMap[currentEditLineup[pinchTargetSlotIdx]?.playerId]?.name})를 대타로
                      변경하겠습니까?
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPinchStep(3)}
                        className="py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-extrabold text-xs"
                      >
                        예
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPinchStep(0);
                          setPinchTargetSlotIdx(null);
                        }}
                        className="py-1.5 rounded-lg bg-slate-800 text-slate-300 font-bold text-xs"
                      >
                        아니요
                      </button>
                    </div>
                  </div>
                )}
                {pinchStep === 3 && (
                  <div className="bg-emerald-500/10 border border-emerald-500/50 rounded-xl p-2.5 space-y-2">
                    <div className="text-xs font-extrabold text-emerald-300">
                      2단계: 투입할 대타 선수를 선택하세요
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {teamRoster.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleCompletePinchHitter(p.id)}
                          className="px-2.5 py-1 rounded-lg bg-slate-950 border border-emerald-500/40 text-xs font-bold text-slate-100 hover:bg-emerald-500 hover:text-slate-950"
                        >
                          {p.name} ({p.position})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Scrollable Batting Order Slots (1~12) */}
              <div className="p-3 overflow-y-auto space-y-2 flex-1">
                {currentEditLineup.map((slot, idx) => {
                  const p = slot.playerId ? playerMap[slot.playerId] : null;
                  const orig = slot.originalPlayerId ? playerMap[slot.originalPlayerId] : null;
                  const isEditingName = editingSlotNameId === slot.slotId;

                  return (
                    <div
                      key={slot.slotId}
                      onClick={() => {
                        if (pinchStep === 1 && slot.playerId) {
                          setPinchTargetSlotIdx(idx);
                          setPinchStep(2);
                        }
                      }}
                      className={`bg-slate-950 border rounded-xl p-2 flex items-center gap-1.5 ${
                        pinchStep === 1 && slot.playerId
                          ? 'border-amber-500 cursor-pointer hover:bg-amber-500/10'
                          : 'border-slate-800'
                      }`}
                    >
                      {/* Slot Number & Reorder */}
                      <div className="flex flex-col items-center shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMoveSlot(idx, -1);
                          }}
                          disabled={idx === 0}
                          className="text-slate-500 hover:text-emerald-400 disabled:opacity-20"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-[11px] font-black text-emerald-400">{idx + 1}번</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMoveSlot(idx, 1);
                          }}
                          disabled={idx === currentEditLineup.length - 1}
                          className="text-slate-500 hover:text-emerald-400 disabled:opacity-20"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Player Select or Inline Name Edit */}
                      <div className="flex-1 min-w-0 space-y-1">
                        {orig && p && (
                          <div className="text-[11px] truncate">
                            <span className="line-through text-slate-500">{orig.name}</span>{' '}
                            <span className="text-emerald-400 font-bold">
                              → 대타 {p.name} ({p.position})
                            </span>
                          </div>
                        )}
                        {isEditingName && p ? (
                          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={editingSlotNameVal}
                              onChange={(e) => setEditingSlotNameVal(e.target.value)}
                              className="flex-1 bg-slate-900 border border-emerald-500 rounded-lg px-2 py-1 text-xs text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveInlinePlayerName(p.id)}
                              className="px-2 py-1 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-bold"
                            >
                              저장
                            </button>
                          </div>
                        ) : (
                          <select
                            value={slot.playerId || ''}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleAssignSlotPlayer(idx, e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                          >
                            <option value="">벤치 선수 배정...</option>
                            {teamRoster.map((rp) => (
                              <option key={rp.id} value={rp.id}>
                                {rp.name} #{rp.jerseyNumber} ({rp.position})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      {/* Inline Name Edit Icon */}
                      {p && !isEditingName && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingSlotNameId(slot.slotId);
                            setEditingSlotNameVal(p.name);
                          }}
                          title="이름 직접 수정"
                          className="p-1.5 rounded-lg bg-slate-900 text-slate-400 hover:text-emerald-300 shrink-0"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Consistent Red Delete Button on ALL slots (filled or empty) */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSlotDeleteTarget({
                            team: lineupModalTeam,
                            slotIndex: idx,
                            playerId: slot.playerId,
                          });
                        }}
                        title="타순/선수 삭제"
                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}

                {/* + 타순 추가 (최대 12번) */}
                {currentEditLineup.length < 12 && (
                  <button
                    type="button"
                    onClick={handleAddLineupSlot}
                    className="w-full py-2.5 rounded-xl border border-dashed border-slate-700 hover:border-emerald-500 text-slate-300 hover:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    타순 추가 (최대 12번)
                  </button>
                )}

                {/* Dedicated P (투수 전담) Slot */}
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 space-y-1.5">
                  <div className="text-[11px] font-extrabold text-amber-300">
                    P (투수 전담 - 타석 미출전)
                  </div>
                  <select
                    value={
                      lineupModalTeam === 'our'
                        ? state.ourDedicatedPitcherId
                        : state.oppDedicatedPitcherId
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setState((prev) => ({
                        ...prev,
                        [lineupModalTeam === 'our'
                          ? 'ourDedicatedPitcherId'
                          : 'oppDedicatedPitcherId']: val,
                      }));
                    }}
                    className="w-full bg-slate-950 border border-amber-500/40 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                  >
                    <option value="">전담 투수 선택...</option>
                    {teamRoster.map((rp) => (
                      <option key={rp.id} value={rp.id}>
                        {rp.name} #{rp.jerseyNumber} ({rp.position})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Slot Delete Choice Prompt (라인업에서만 제외 vs 선수 및 모든 기록 완전 삭제) */}
        {slotDeleteTarget && (
          <div className="fixed inset-0 z-[60] bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[350px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-black text-slate-50">
                {slotDeleteTarget.slotIndex + 1}번 타순 삭제 방식 선택
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {slotDeleteTarget.playerId
                  ? `'${playerMap[slotDeleteTarget.playerId]?.name}' 선수를 오늘 라인업에서만 제외할지, 앱 전체에서 기록과 함께 완전 삭제할지 선택하세요.`
                  : '비어 있는 타순 슬롯을 라인업에서 제거합니다.'}
              </p>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    handleRemoveFromLineupOnly(slotDeleteTarget.team, slotDeleteTarget.slotIndex)
                  }
                  className="w-full py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold text-xs"
                >
                  라인업에서만 제외
                </button>
                {slotDeleteTarget.playerId && (
                  <button
                    type="button"
                    onClick={() => handlePermanentDeletePlayer(slotDeleteTarget.playerId)}
                    className="w-full py-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 font-extrabold text-xs"
                  >
                    선수 및 모든 기록 완전 삭제
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSlotDeleteTarget(null)}
                  className="w-full py-2 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
                >
                  취소
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Season Stats Only Reset Confirmation Modal (keeps players & photos) */}
        {showSeasonStatsResetModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[360px] bg-slate-900 border border-amber-500/50 rounded-2xl p-4 space-y-3 shadow-2xl">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-400 shrink-0" />
                <h3 className="text-sm font-black text-amber-300">시즌 기록만 전체 초기화</h3>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                모든 선수의 <strong className="text-amber-300">포수·S존 누적 기록, 완료 경기, 진행 중 경기</strong>를 0으로 초기화하고 소속을 전체(미배정)로 돌리시겠습니까?
              </p>
              <p className="text-[11px] text-emerald-300/90 bg-slate-950/80 border border-emerald-500/30 rounded-xl px-3 py-2 leading-relaxed">
                유지 항목: 추가한 선수 전체, 프로필 사진, 이름, 등번호, 주 포지션, 투타 유형, 실력 티어
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowSeasonStatsResetModal(false)}
                  className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleResetSeasonStatsOnly}
                  className="py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 font-extrabold text-xs"
                >
                  기록만 초기화
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Cold Game / No-Game Choice Modal */}
        {showColdGameModal && (() => {
          const coldMinInning = currentRegInnings === 7 ? 4 : 3;
          const isOfficialInningReached = state.inning >= coldMinInning;
          const coldStarterMinIp = currentRegInnings === 7 ? 3 : 2;
          return (
            <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
              <div className="w-full max-w-[370px] bg-slate-900 border border-amber-500/50 rounded-2xl p-4 space-y-3.5 shadow-2xl">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    경기 조기 종료 (콜드게임)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowColdGameModal(false)}
                    className="p-1 text-slate-400 hover:text-slate-100"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-semibold">현재 진행</span>
                    <span className="font-black text-slate-100">
                      {state.inning}회{state.isBottom ? '말' : '초'} · 우리팀 {state.awayScore} : {state.homeScore} 상대팀
                    </span>
                  </div>
                  <div
                    className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border ${
                      isOfficialInningReached
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    }`}
                  >
                    {isOfficialInningReached
                      ? `정식 경기 성립 기준 충족 (${currentRegInnings}이닝 경기 · ${coldMinInning}회 이상)`
                      : `정식 경기 성립 기준 미달 (${coldMinInning}회 미만) — 노게임 권장`}
                  </div>
                </div>

                <p className="text-[11px] text-slate-300 leading-relaxed">
                  이번 경기를 <strong className="text-amber-300">노게임(기록 취소)</strong>으로 처리할지,{' '}
                  <strong className="text-emerald-300">콜드게임(기록 인정)</strong>으로 마감할지 선택하세요.
                  <br />
                  <span className="text-slate-400">
                    ※ 기록 인정 시 선발 승리 요건은 1이닝 완화된 {coldStarterMinIp}이닝으로 적용됩니다.
                  </span>
                </p>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleManualColdGame}
                    className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs transition"
                  >
                    기록으로 인정 (콜드게임 종료 · 선발 {coldStarterMinIp}이닝 기준)
                  </button>
                  <button
                    type="button"
                    onClick={handleManualNoGame}
                    className="w-full py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-extrabold text-xs transition"
                  >
                    노게임 처리 (이번 경기 기록 전부 취소)
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowColdGameModal(false)}
                    className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition"
                  >
                    취소 (경기 계속 진행)
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Reset Game Confirmation Modal */}
        {showResetGameModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[350px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-black text-slate-50">현재 경기를 초기화할까요?</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                현재 스코어, 이닝(1회초), 아웃, 주자, 투구수 및 경기 타임라인이 초기화됩니다.
                <strong className="text-emerald-300"> 선수들의 누적 스탯은 유지</strong>됩니다.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowResetGameModal(false)}
                  className="py-2.5 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleConfirmResetGame}
                  className="py-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 font-extrabold text-xs"
                >
                  경기 초기화
                </button>
              </div>
            </div>
          </div>
        )}

        {/* JSON Backup / Restore Modal */}
        {showBackupModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-[390px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3.5 max-h-[88vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-50">JSON 백업 / 불러오기</h3>
                  <p className="text-[11px] text-slate-400">
                    전체 선수({state.players.length}명)와 경기·누적 기록을 파일 또는 텍스트로 저장·복원
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBackupModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* 1. File Backup & Restore */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                <div className="text-xs font-extrabold text-emerald-400">1. 파일로 저장 / 불러오기</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadJsonBackup}
                    className="py-2.5 px-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    백업 파일 저장
                  </button>
                  <label className="py-2.5 px-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>백업 파일 열기</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => {
                        handleUploadJsonBackupFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* 2. Copy/Paste Text Backup (for KakaoTalk / Notes) */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-amber-300">
                    2. 텍스트 코드 복사 / 붙여넣기 복원
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyJsonBackup}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[11px] font-bold flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    코드 복사
                  </button>
                </div>
                <textarea
                  rows={4}
                  placeholder="카톡이나 메모장에 저장해 둔 백업 JSON 코드를 여기에 붙여넣고 아래 복원 버튼을 누르세요..."
                  value={restoreJsonText}
                  onChange={(e) => setRestoreJsonText(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-xl p-2.5 text-[11px] text-slate-200 placeholder:text-slate-500 outline-none font-mono"
                />
                <button
                  type="button"
                  disabled={!restoreJsonText.trim()}
                  onClick={() => applyRestoredJsonString(restoreJsonText)}
                  className={`w-full py-2 rounded-xl text-xs font-extrabold transition ${
                    restoreJsonText.trim()
                      ? 'bg-amber-400 hover:bg-amber-500 text-slate-950'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  붙여넣은 코드로 복원하기
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Reset DB Confirmation Modal */}
        {showResetDbModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[350px] bg-slate-900 border border-amber-500/50 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-black text-amber-300">초기 데이터 복원</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                로컬 저장소(localStorage)의 모든 데이터를 초기화하고 기본 샘플 선수 및 경기 데이터로 복원하시겠습니까?
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowResetDbModal(false)}
                  className="py-2.5 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleConfirmResetDb}
                  className="py-2.5 rounded-xl bg-amber-500 text-slate-950 font-extrabold text-xs"
                >
                  복원하기
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Soft Warning Inline Edit Modal */}
        {editingWarningId && (() => {
          const targetWarn = (state.softWarnings || []).find((w) => w.id === editingWarningId);
          if (!targetWarn) return null;
          return (
            <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
              <div className="w-full max-w-[350px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-black text-slate-50">
                  {targetWarn.inningText} {targetWarn.batterOrder}번 ({targetWarn.batterName}) 기록 수정
                </h3>
                <div className="space-y-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">타석 결과</label>
                    <select
                      value={warningEditForm.result}
                      onChange={(e) =>
                        setWarningEditForm((f) => ({ ...f, result: e.target.value }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                    >
                      {['1루타', '2루타', '3루타', '홈런', '희생플라이', '번트', '볼넷', '삼진', '땅볼 아웃', '뜬공 아웃'].map(
                        (r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">타점 (RBI)</label>
                    <input
                      type="number"
                      min="0"
                      max="4"
                      value={warningEditForm.rbi}
                      onChange={(e) =>
                        setWarningEditForm((f) => ({ ...f, rbi: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingWarningId(null)}
                    className="py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setState((prev) => ({
                        ...prev,
                        softWarnings: (prev.softWarnings || []).map((item) =>
                          item.id === editingWarningId
                            ? {
                                ...item,
                                status: 'edited',
                                reason: '',
                                result: warningEditForm.result,
                                rbi: warningEditForm.rbi,
                              }
                            : item
                        ),
                        gameTimeline: prev.gameTimeline.map((log) =>
                          log.id === targetWarn.logId
                            ? {
                                ...log,
                                result: warningEditForm.result,
                                rbi: warningEditForm.rbi,
                                note: `복기 수정 완료 (타점 ${warningEditForm.rbi})`,
                              }
                            : log
                        ),
                      }));
                      setEditingWarningId(null);
                      showToast('오기입 기록이 수정되었습니다', 'emerald');
                    }}
                    className="py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
                  >
                    수정 저장
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Tab 2: Edit Timeline Play Modal */}
        {editingPlayLog && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[350px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-black text-slate-50">
                플레이 수정 ({editingPlayLog.timestamp})
              </h3>
              <select
                value={editPlayResult}
                onChange={(e) => setEditPlayResult(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
              >
                {[
                  '번트',
                  '1루타',
                  '2루타',
                  '3루타',
                  '홈런',
                  '볼넷',
                  '사구',
                  '삼진',
                  '땅볼 아웃',
                  '뜬공 아웃',
                  '병살타',
                  '실책 출루',
                  '포수 타격방해',
                  '희생플라이',
                  '도루',
                  '도루 저지',
                  '직선타',
                  '견제사',
                ].map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPlayLog(null)}
                  className="py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleSaveTimelineEdit}
                  className="py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
                >
                  저장
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Add Player Modal */}
        {showAddPlayerModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-end sm:items-center justify-center p-3">
            <form
              onSubmit={handleCreatePlayerTab4}
              className="w-full max-w-[390px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3 max-h-[88vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-50">신규 선수 추가 (스탯 0 초기화)</h3>
                <button
                  type="button"
                  onClick={() => setShowAddPlayerModal(false)}
                  className="p-1 text-slate-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">이름 *</label>
                  <input
                    type="text"
                    required
                    placeholder="예: 홍길동"
                    value={newPlayerForm.name}
                    onChange={(e) =>
                      setNewPlayerForm((f) => ({ ...f, name: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">등번호</label>
                  <input
                    type="number"
                    placeholder="예: 99"
                    value={newPlayerForm.jerseyNumber}
                    onChange={(e) =>
                      setNewPlayerForm((f) => ({ ...f, jerseyNumber: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">주 포지션 (투수·포수·내야·외야)</label>
                  <select
                    value={newPlayerForm.position}
                    onChange={(e) =>
                      setNewPlayerForm((f) => ({ ...f, position: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  >
                    {POSITION_GROUPS.map((grp) => (
                      <optgroup key={grp.label} label={grp.label}>
                        {grp.positions.map((pos) => (
                          <option key={pos} value={pos}>
                            {pos} ({POSITION_KO[pos]})
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">투타 유형</label>
                  <select
                    value={newPlayerForm.throwsBats}
                    onChange={(e) =>
                      setNewPlayerForm((f) => ({ ...f, throwsBats: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  >
                    {THROWS_BATS_OPTIONS.map((tb) => (
                      <option key={tb} value={tb}>
                        {tb}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">실력 티어</label>
                  <select
                    value={newPlayerForm.tier}
                    onChange={(e) =>
                      setNewPlayerForm((f) => ({ ...f, tier: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  >
                    {TIER_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        티어 {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">기본 소속</label>
                  <div className="w-full bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-400">
                    전체 (등록 후 수정)
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1">
                  프로필 사진 업로드 (로컬 Base64 저장)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    handlePhotoUploadFile(e.target.files?.[0], (url) =>
                      setNewPlayerForm((f) => ({ ...f, avatarUrl: url }))
                    )
                  }
                  className="w-full text-xs text-slate-400 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-emerald-300 file:font-bold"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-sm"
              >
                선수 등록 (OPS 0.000 / ERA 0.00)
              </button>
            </form>
          </div>
        )}

        {/* Tab 4: Edit Player Modal */}
        {editingRosterPlayer && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-end sm:items-center justify-center p-3">
            <form
              onSubmit={handleSaveEditRosterPlayer}
              className="w-full max-w-[390px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3 max-h-[88vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-50">
                  선수 정보 수정 ({editingRosterPlayer.name})
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingRosterPlayer(null)}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">이름 *</label>
                  <input
                    type="text"
                    required
                    value={editRosterForm.name}
                    onChange={(e) =>
                      setEditRosterForm((f) => ({ ...f, name: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">등번호</label>
                  <input
                    type="number"
                    value={editRosterForm.jerseyNumber}
                    onChange={(e) =>
                      setEditRosterForm((f) => ({ ...f, jerseyNumber: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">주 포지션 (투수·포수·내야·외야)</label>
                  <select
                    value={editRosterForm.position}
                    onChange={(e) =>
                      setEditRosterForm((f) => ({ ...f, position: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  >
                    {POSITION_GROUPS.map((grp) => (
                      <optgroup key={grp.label} label={grp.label}>
                        {grp.positions.map((pos) => (
                          <option key={pos} value={pos}>
                            {pos} ({POSITION_KO[pos]})
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">투타 유형</label>
                  <select
                    value={editRosterForm.throwsBats}
                    onChange={(e) =>
                      setEditRosterForm((f) => ({ ...f, throwsBats: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  >
                    {THROWS_BATS_OPTIONS.map((tb) => (
                      <option key={tb} value={tb}>
                        {tb}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">실력 티어</label>
                  <select
                    value={editRosterForm.tier}
                    onChange={(e) =>
                      setEditRosterForm((f) => ({ ...f, tier: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  >
                    {TIER_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        티어 {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">소속</label>
                  <select
                    value={editRosterForm.team}
                    onChange={(e) =>
                      setEditRosterForm((f) => ({ ...f, team: e.target.value }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="unassigned">전체 (미배정)</option>
                    <option value="our">우리팀</option>
                    <option value="opponent">상대팀</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <button
                  type="button"
                  onClick={() => setResetPlayerConfirm(editingRosterPlayer)}
                  className="w-full py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>이 선수 기록 초기화 (소속 → 전체)</span>
                </button>
                <p className="text-[10px] text-slate-400 text-center leading-snug">
                  프로필 사진·이름·등번호·주 포지션·투타 유형·실력 티어는 유지됩니다.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingRosterPlayer(null)}
                  className="py-2.5 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs"
                >
                  수정 저장
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Tab 4: Single Player Record Reset Confirmation Modal */}
        {resetPlayerConfirm && (
          <div className="fixed inset-0 z-[60] bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[360px] bg-slate-900 border border-amber-500/50 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-400 shrink-0" />
                <h3 className="text-sm font-black text-amber-300">선수 기록 초기화</h3>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                <span className="font-bold text-slate-100">{resetPlayerConfirm.name}</span> 선수의 타자·투수 누적 기록과 진행 중인 경기 로그를 초기화하고, 소속을{' '}
                <span className="font-bold text-amber-300">전체 (미배정)</span>으로 돌리시겠습니까?
              </p>
              <p className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 leading-relaxed">
                유지 항목: 프로필 사진, 이름, 등번호, 주 포지션, 투타 유형, 실력 티어
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setResetPlayerConfirm(null)}
                  className="py-2.5 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={() => handleResetSinglePlayerStats(resetPlayerConfirm.id)}
                  className="py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 font-extrabold text-xs"
                >
                  기록 초기화
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Permanent Delete Confirmation Modal */}
        {deletePlayerConfirm && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[360px] bg-slate-900 border border-rose-500/50 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-black text-rose-400">선수 영구 삭제</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {deletePlayerConfirm.name} 선수를 모든 누적 기록(타자/투수 스탯 및 경기 로그)과 함께 영구 삭제하시겠습니까?
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDeletePlayerConfirm(null)}
                  className="py-2.5 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={() => handlePermanentDeletePlayer(deletePlayerConfirm.id)}
                  className="py-2.5 rounded-xl bg-rose-500/20 border border-rose-500/50 text-rose-300 font-extrabold text-xs"
                >
                  삭제 (기록 포함)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 5: Photo Edit Modal */}
        {showPhotoModal && statPlayer && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-[380px] bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-50">
                  {statPlayer.name} 프로필 사진 수정
                </h3>
                <button
                  type="button"
                  onClick={() => setShowPhotoModal(false)}
                  className="p-1 text-slate-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1.5">
                  기기에서 이미지 업로드
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    handlePhotoUploadFile(e.target.files?.[0], (url) =>
                      handleUpdatePlayerAvatar(statPlayer.id, url)
                    )
                  }
                  className="w-full text-xs text-slate-300 file:mr-2 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-emerald-500 file:text-slate-950 file:font-extrabold"
                />
              </div>

              <div>
                <div className="text-[11px] text-slate-400 mb-2">프리셋 아바타 선택</div>
                <div className="grid grid-cols-3 gap-2">
                  {PRESET_AVATARS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        handleUpdatePlayerAvatar(statPlayer.id, createPresetDataUrl(preset))
                      }
                      className="p-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500 flex flex-col items-center gap-1"
                    >
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center text-xl"
                        style={{ background: preset.bg }}
                      >
                        {preset.emoji}
                      </div>
                      <span className="text-[10px] text-slate-300 truncate max-w-full">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Add Players From Entire Roster Modal */}
        {showAddFromAllModal && (() => {
          const q = aiModalSearch.trim().toLowerCase();
          const filteredModalPlayers = [...state.players]
            .filter((p) => {
              if (aiModalTeamFilter === 'our' && p.team !== 'our') return false;
              if (aiModalTeamFilter === 'opponent' && p.team !== 'opponent') return false;
              if (aiModalTeamFilter === 'unassigned' && p.team !== 'unassigned') return false;
              if (q) {
                const nameMatch = (p.name || '').toLowerCase().includes(q);
                const numMatch = String(p.jerseyNumber || '').includes(q);
                if (!nameMatch && !numMatch) return false;
              }
              return true;
            })
            .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'));
          const selectableIds = filteredModalPlayers
            .filter((p) => !aiPoolPlayerIds.includes(p.id))
            .map((p) => p.id);
          const allSelectablePicked =
            selectableIds.length > 0 &&
            selectableIds.every((id) => modalPickPlayerIds.includes(id));

          return (
            <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-end sm:items-center justify-center p-3">
              <div className="w-full max-w-[390px] max-h-[85vh] bg-slate-900 border border-slate-700 rounded-2xl p-4 flex flex-col space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-slate-50">전체 선수 중 추가하기</h3>
                    <p className="text-[11px] text-slate-400">
                      전체 {state.players.length}명 중 AI 팀 밸런싱에 넣을 선수를 선택하세요
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddFromAllModal(false)}
                    className="p-1 text-slate-400 hover:text-slate-100"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Search Input */}
                <input
                  type="text"
                  value={aiModalSearch}
                  onChange={(e) => setAiModalSearch(e.target.value)}
                  placeholder="이름 또는 등번호 검색..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />

                {/* Team Filter Tabs (Default: 전체) */}
                <div className="grid grid-cols-4 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                  {[
                    { key: 'all', label: `전체 (${state.players.length})` },
                    { key: 'our', label: '우리팀' },
                    { key: 'opponent', label: '상대팀' },
                    { key: 'unassigned', label: '미배정' },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setAiModalTeamFilter(tab.key)}
                      className={`py-1.5 px-1 rounded-lg text-[10px] font-extrabold transition truncate ${
                        aiModalTeamFilter === tab.key
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Quick Select / Clear Row */}
                <div className="flex items-center justify-between text-[11px] px-0.5">
                  <span className="text-slate-400">
                    표시 {filteredModalPlayers.length}명 · 선택{' '}
                    <span className="text-emerald-400 font-bold">{modalPickPlayerIds.length}명</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={selectableIds.length === 0}
                      onClick={() => {
                        if (allSelectablePicked) {
                          setModalPickPlayerIds((prev) =>
                            prev.filter((id) => !selectableIds.includes(id))
                          );
                        } else {
                          setModalPickPlayerIds((prev) =>
                            Array.from(new Set([...prev, ...selectableIds]))
                          );
                        }
                      }}
                      className="text-emerald-400 hover:text-emerald-300 font-bold disabled:text-slate-600"
                    >
                      {allSelectablePicked ? '목록 해제' : '목록 전체 선택'}
                    </button>
                    {modalPickPlayerIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setModalPickPlayerIds([])}
                        className="text-slate-400 hover:text-rose-400 font-bold"
                      >
                        초기화
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
                  {filteredModalPlayers.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      조건에 맞는 선수가 없습니다.
                    </div>
                  ) : (
                    filteredModalPlayers.map((p) => {
                      const alreadyInPool = aiPoolPlayerIds.includes(p.id);
                      const picked = modalPickPlayerIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={alreadyInPool}
                          onClick={() =>
                            setModalPickPlayerIds((prev) =>
                              prev.includes(p.id)
                                ? prev.filter((id) => id !== p.id)
                                : [...prev, p.id]
                            )
                          }
                          className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-left transition ${
                            alreadyInPool
                              ? 'bg-slate-950/40 border-slate-800/60 opacity-50 cursor-not-allowed'
                              : picked
                              ? 'bg-emerald-500/15 border-emerald-500/50'
                              : 'bg-slate-950 border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                alreadyInPool || picked
                                  ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                  : 'border-slate-600'
                              }`}
                            >
                              {(alreadyInPool || picked) && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-100 truncate">
                                {p.name} <span className="text-slate-400 font-normal">#{p.jerseyNumber}</span>
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {p.team === 'our' ? '우리팀' : p.team === 'opponent' ? '상대팀' : '미배정'} · {p.position} · 티어 {p.tier} · OPS {formatOps(p.batterStats.ops)}
                              </div>
                            </div>
                          </div>
                          {alreadyInPool && (
                            <span className="text-[10px] font-bold text-emerald-400 shrink-0">
                              포함됨
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddFromAllModal(false)}
                    className="py-2.5 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    disabled={modalPickPlayerIds.length === 0}
                    onClick={() => {
                      const pickSet = new Set(modalPickPlayerIds);
                      let autoLoadedCount = 0;
                      const prefsPatch = {};
                      const avoidsPatch = {};
                      state.players.forEach((p) => {
                        if (!pickSet.has(p.id)) return;
                        const sp = Array.isArray(p.savedPreferredPositions) ? p.savedPreferredPositions : [];
                        const sa = Array.isArray(p.savedAvoidedPositions) ? p.savedAvoidedPositions : [];
                        let loadedThis = false;
                        if (sp.length > 0 && !(preferredPositionsMap[p.id] && preferredPositionsMap[p.id].length > 0)) {
                          prefsPatch[p.id] = [...sp];
                          loadedThis = true;
                        }
                        if (sa.length > 0 && !(avoidedPositionsMap[p.id] && avoidedPositionsMap[p.id].length > 0)) {
                          avoidsPatch[p.id] = [...sa];
                          loadedThis = true;
                        }
                        if (loadedThis) autoLoadedCount += 1;
                      });
                      setAiPoolPlayerIds((prev) => Array.from(new Set([...prev, ...modalPickPlayerIds])));
                      setSelectedAttendees((prev) => Array.from(new Set([...prev, ...modalPickPlayerIds])));
                      if (Object.keys(prefsPatch).length > 0) {
                        setPreferredPositionsMap((prev) => ({ ...prev, ...prefsPatch }));
                      }
                      if (Object.keys(avoidsPatch).length > 0) {
                        setAvoidedPositionsMap((prev) => ({ ...prev, ...avoidsPatch }));
                      }
                      setShowAddFromAllModal(false);
                      showToast(
                        autoLoadedCount > 0
                          ? `${modalPickPlayerIds.length}명 추가됨 (저장된 보직 ${autoLoadedCount}명 자동 적용)`
                          : `${modalPickPlayerIds.length}명의 선수가 AI 팀 밸런싱에 추가되었습니다`,
                        'emerald'
                      );
                    }}
                    className={`py-2.5 rounded-xl font-extrabold text-xs transition ${
                      modalPickPlayerIds.length === 0
                        ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        : 'bg-emerald-500 hover:bg-emerald-600 text-slate-950'
                    }`}
                  >
                    선택 추가 ({modalPickPlayerIds.length}명)
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Tab 3: AI Lineup & Field Defense Graphic Share Modal */}
        {showAiShareModal && aiResult && (
          <div className="fixed inset-0 z-50 bg-slate-950/90 flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-[400px] max-h-[90vh] bg-slate-900 border border-slate-700 rounded-2xl p-4 flex flex-col space-y-3 shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-50 flex items-center gap-1.5">
                    <Share2 className="w-4 h-4 text-emerald-400" />
                    라인업 &amp; 수비 표지 공유
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    전체 대진표와 A/B팀 야구장 수비 표지 3장이 함께 생성됩니다
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAiShareModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* 3 Preview Tabs */}
              <div className="grid grid-cols-3 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                {[
                  { key: 'matchup', label: '전체 대진표' },
                  { key: 'fieldA', label: 'A팀 수비 표지' },
                  { key: 'fieldB', label: 'B팀 수비 표지' },
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setAiShareTab(t.key)}
                    className={`py-1.5 px-1 rounded-lg text-[11px] font-extrabold transition ${
                      aiShareTab === t.key
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Image Preview */}
              <div className="flex-1 overflow-y-auto rounded-xl bg-slate-950 border border-slate-800 p-2 flex items-center justify-center">
                {aiSharePreviews[aiShareTab] ? (
                  <img
                    src={aiSharePreviews[aiShareTab]}
                    alt="라인업 미리보기"
                    className="w-full h-auto rounded-lg shadow-lg"
                  />
                ) : (
                  <div className="py-12 text-xs text-slate-500">이미지를 생성하는 중...</div>
                )}
              </div>

              {/* Share & Download Buttons */}
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date().toISOString().slice(0, 10);
                    const fileMap = {
                      matchup: `스탯로그_라인업_${today}.png`,
                      fieldA: `스탯로그_A팀_수비표지_${today}.png`,
                      fieldB: `스탯로그_B팀_수비표지_${today}.png`,
                    };
                    applyAiLineupToEditor(aiResult);
                    triggerDownloadDataUrl(aiSharePreviews[aiShareTab], fileMap[aiShareTab]);
                    showToast('현재 표지 저장 & 라인업 편집에 자동 반영되었습니다!', 'emerald');
                  }}
                  className="py-2.5 px-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-extrabold text-xs flex items-center justify-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  현재 표지 저장
                </button>
                <button
                  type="button"
                  onClick={handleShareAllAiImages}
                  className="py-2.5 px-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg transition active:scale-95"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  3장 한 번에 공유
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 5: Share Stat Card Modal */}
        {showShareCardModal && statPlayer && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
            <div className="w-full max-w-[360px] bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/60 border border-emerald-500/50 rounded-3xl p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-emerald-400 tracking-wider">
                  AMATEUR BASEBALL CARD
                </span>
                <button
                  type="button"
                  onClick={() => setShowShareCardModal(false)}
                  className="text-slate-400 hover:text-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex items-center gap-3">
                {renderAvatar(statPlayer, 'w-16 h-16 text-lg')}
                <div>
                  <div className="text-lg font-black text-slate-50">
                    {statPlayer.name} #{statPlayer.jerseyNumber}
                  </div>
                  <div className="text-xs text-emerald-300 font-bold">
                    {POSITION_KO[statPlayer.position]} · {statPlayer.throwsBats}
                    {!isReadOnlyUser ? ` · 티어 ${statPlayer.tier}` : ''}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 bg-slate-950/80 rounded-2xl p-3 text-center border border-slate-800">
                <div>
                  <div className="text-[10px] text-slate-400">타율</div>
                  <div className="text-sm font-black text-emerald-400">
                    {formatAvg(activeStatBatter.avg)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">OPS</div>
                  <div className="text-sm font-black text-slate-50">
                    {formatOps(activeStatBatter.ops)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">ERA</div>
                  <div className="text-sm font-black text-amber-400">
                    {formatEra(
                      activeStatPitcher.era,
                      activeStatPitcherRaw.pitchingOuts,
                      activeStatPitcherRaw.earnedRuns
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopyStatCard(statPlayer)}
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
              >
                <Copy className="w-4 h-4" />
                스탯 요약 복사하기
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}