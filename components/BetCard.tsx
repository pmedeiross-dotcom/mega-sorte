
import React, { useState, useMemo } from 'react';
import { Bet, HistoricalScoringConfig, OfficialDrawResult } from '../types';
import NumberBall from './NumberBall';
import { Trash2, Share2, Calendar, Activity, Calculator, FileDown, Copy, Check, Award, Cloud, History, ChevronDown, ChevronUp, Target, Star, Grid3X3 } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { getStrategyMeta } from '../utils/strategyCatalog';
import { combinations } from '../utils/probabilityEngine';
import { analyzeQuadraRecurrence } from '../utils/historicalExclusion';
import {
  analyzeGameTernosAndQuadras,
  DEFAULT_HISTORICAL_SCORING_CONFIG,
  getMegaSenaHistoricalIndex
} from '../utils/historicalTernoQuadraEngine';

export interface PastContestMatch {
  contest: number;
  date: string;
  hits: number;
  matchedNumbers: number[];
  trevosHits?: number;
  matchedTrevos?: number[];
}

export interface PastComparisonSummary {
  totalContestsChecked: number;
  bestMatch: PastContestMatch | null;
  notableMatches: PastContestMatch[];
  countsByTier: Record<number, number>;
}

interface BetCardProps {
  bet: Bet;
  drawnNumbers?: number[];
  drawnTrevos?: number[];
  extraHistoricalDraws?: number[][];
  latestOfficialDraw?: OfficialDrawResult;
  historicalScoringConfig?: Partial<HistoricalScoringConfig>;
  onDelete: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  onAnalyze: (id: string) => Promise<void>;
  isAnalyzing: boolean;
  pastComparison?: PastComparisonSummary;
  onSelectContest?: (contestNumber: number) => void;
  selectedContestNumber?: number | 'custom';
}

const BetCard: React.FC<BetCardProps> = ({
  bet,
  drawnNumbers,
  drawnTrevos,
  extraHistoricalDraws,
  latestOfficialDraw,
  historicalScoringConfig,
  onDelete,
  onToggleFavorite,
  onAnalyze,
  isAnalyzing,
  pastComparison,
  onSelectContest,
  selectedContestNumber
}) => {
  const [copied, setCopied] = useState(false);
  const [showAllPastMatches, setShowAllPastMatches] = useState(false);
  const [showRepeatedQuads, setShowRepeatedQuads] = useState(false);
  const [detailTab, setDetailTab] = useState<'ternos' | 'quadras'>('quadras');
  const isMaisMilionaria = bet.lottery === 'maismilionaria';
  const isLotofacil = bet.lottery === 'lotofacil';
  const isMegaSena = !isLotofacil && !isMaisMilionaria;

  const megaJointReport = useMemo(() => {
    if (!isMegaSena || bet.numbers.length < 4) return null;
    const idx = getMegaSenaHistoricalIndex(latestOfficialDraw, extraHistoricalDraws);
    return analyzeGameTernosAndQuadras(bet.numbers, idx, {
      scoringConfig: { ...DEFAULT_HISTORICAL_SCORING_CONFIG, ...(historicalScoringConfig || {}) },
      includeGroupDetails: showRepeatedQuads
    });
  }, [isMegaSena, bet.numbers, latestOfficialDraw, extraHistoricalDraws, historicalScoringConfig, showRepeatedQuads]);

  const quadraStats = useMemo(() => {
    if (!isMaisMilionaria || bet.numbers.length < 4) return null;
    return analyzeQuadraRecurrence(bet.numbers, 'maismilionaria', extraHistoricalDraws);
  }, [bet.numbers, isMaisMilionaria, extraHistoricalDraws]);

  // Contagem de acertos se houver sorteio selecionado
  const hitsCount = drawnNumbers && drawnNumbers.length > 0
    ? bet.numbers.filter(n => drawnNumbers.includes(n)).length
    : 0;

  const trevosHitCount = isMaisMilionaria && drawnTrevos && bet.trevos
    ? bet.trevos.filter(t => drawnTrevos.includes(t)).length
    : 0;

  const handleCopy = () => {
    const text = bet.numbers.map(n => n.toString().padStart(2, '0')).join(' - ');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = () => {
    const title = isLotofacil ? 'Minha Aposta Lotofácil' : isMaisMilionaria ? 'Minha Aposta +Milionária' : 'Minha Aposta Mega-Sena';
    const text = `Aposta ${isLotofacil ? 'Lotofácil' : isMaisMilionaria ? '+Milionária' : 'Mega-Sena'}: ${bet.numbers.map(n => n.toString().padStart(2, '0')).join(' - ')} (Soma: ${bet.sum}). Gerado no Mega Sorte!`;
    if (navigator.share) {
      navigator.share({ title, text }).catch(console.error);
    } else {
      handleCopy();
    }
  };

  const downloadPDF = () => {
    const doc = new jsPDF();
    const date = new Date(bet.createdAt).toLocaleDateString('pt-BR');
    const lotTitle = isLotofacil ? 'Lotofácil' : isMaisMilionaria ? '+Milionária' : 'Mega-Sena';
    
    doc.setFontSize(22);
    doc.setTextColor(isLotofacil ? 147 : 32, isLotofacil ? 0 : 152, isLotofacil ? 137 : 105);
    doc.text(`${lotTitle} Sorte - Cartão de Jogo`, 20, 20);
    
    doc.setFontSize(11);
    doc.setTextColor(100);
    doc.text(`Data do Jogo: ${date}`, 20, 30);
    doc.text(`Modalidade: ${bet.type.toUpperCase()}`, 20, 37);
    
    doc.setFontSize(16);
    doc.setTextColor(0);
    doc.text('Dezenas Marcadas:', 20, 52);
    doc.text(bet.numbers.map(n => n.toString().padStart(2, '0')).join('  -  '), 20, 62);
    
    doc.setFontSize(11);
    doc.setTextColor(60);
    doc.text(`Soma Total das Dezenas: ${bet.sum} (${bet.sumStatus === 'ideal' ? 'Média Ideal' : 'Fora da Média'})`, 20, 78);
    
    if (bet.reasoning) {
      doc.setFontSize(10);
      doc.setTextColor(80);
      doc.text('Fundamento Estatístico:', 20, 92);
      const splitReason = doc.splitTextToSize(bet.reasoning, 170);
      doc.text(splitReason, 20, 99);
    }
    
    doc.save(`aposta-${isLotofacil ? 'lotofacil' : isMaisMilionaria ? 'maismilionaria' : 'mega-sena'}-${bet.id}.pdf`);
  };

  const getSumBadge = () => {
    switch(bet.sumStatus) {
      case 'ideal': return { color: 'bg-emerald-100 text-emerald-800 border-emerald-200', label: 'Faixa Ideal' };
      case 'high': return { color: 'bg-amber-100 text-amber-800 border-amber-200', label: 'Soma Alta' };
      case 'low': return { color: 'bg-blue-100 text-blue-800 border-blue-200', label: 'Soma Baixa' };
      default: return { color: 'bg-gray-100 text-gray-800 border-gray-200', label: 'Soma' };
    }
  };

  const getTypeBadge = () => {
    switch(bet.type) {
      case 'ai': return { color: 'bg-purple-100 text-purple-800 border-purple-200', label: 'IA Estatística' };
      case 'smart_rules': return { color: isLotofacil ? 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200' : 'bg-emerald-100 text-emerald-800 border-emerald-200', label: 'Regras Rápidas' };
      case 'random': return { color: 'bg-blue-100 text-blue-800 border-blue-200', label: 'Surpresinha' };
      default: return { color: 'bg-slate-100 text-slate-800 border-slate-200', label: 'Manual' };
    }
  };

  const sumBadge = getSumBadge();
  const typeBadge = getTypeBadge();

  // Par/ímpar
  const evenCount = bet.numbers.filter(n => n % 2 === 0).length;
  const oddCount = bet.numbers.length - evenCount;

  return (
    <div className={`bg-white rounded-2xl shadow-sm border p-4 sm:p-5 mb-4 hover:shadow-md transition-all flex flex-col h-full ${
      (isLotofacil && hitsCount >= 11) || (!isLotofacil && hitsCount >= 4)
        ? 'border-amber-400 ring-2 ring-amber-300/40 bg-gradient-to-b from-amber-50/40 to-white' 
        : bet.isFavorite
        ? 'border-amber-300 ring-1 ring-amber-200/70 bg-gradient-to-b from-amber-50/20 to-white'
        : isLotofacil 
        ? 'border-purple-200' 
        : 'border-emerald-100'
    }`}>
      {/* Cabeçalho do Card */}
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <div className="flex items-center space-x-2 text-emerald-700">
          <Calendar size={13} className={isLotofacil ? 'text-purple-500' : 'text-emerald-500'} />
          <span className="text-[11px] font-semibold">
            {new Date(bet.createdAt).toLocaleDateString('pt-BR')}
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${typeBadge.color}`}>
            {typeBadge.label}
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
            isLotofacil 
              ? 'bg-purple-100 text-purple-900 border-purple-300' 
              : isMaisMilionaria 
              ? 'bg-amber-100 text-amber-900 border-amber-300' 
              : 'bg-emerald-100 text-emerald-900 border-emerald-300'
          }`}>
            {isLotofacil ? 'Lotofácil' : isMaisMilionaria ? '+Milionária' : 'Mega-Sena'}
          </span>
          {bet.isCloudSynced && (
            <span 
              className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-teal-50 text-teal-700 border border-teal-200"
              title="Salvo na nuvem do Google Firestore. Acessível em qualquer navegador."
            >
              <Cloud size={10} />
              <span>Nuvem</span>
            </span>
          )}
        </div>

        {/* Ações */}
        <div className="flex items-center space-x-1">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={() => onToggleFavorite(bet.id)}
              aria-pressed={Boolean(bet.isFavorite)}
              aria-label={bet.isFavorite ? 'Remover dos favoritos' : 'Favoritar aposta'}
              title={bet.isFavorite ? 'Remover dos favoritos' : 'Favoritar aposta'}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                bet.isFavorite
                  ? 'text-amber-500 bg-amber-50 hover:bg-amber-100 ring-1 ring-amber-200'
                  : 'text-gray-400 hover:text-amber-500 hover:bg-amber-50/70'
              }`}
            >
              <Star
                size={16}
                className={bet.isFavorite ? 'fill-amber-400 text-amber-500' : ''}
              />
            </button>
          )}
          <button 
            type="button" 
            onClick={handleCopy} 
            className="p-1.5 text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer" 
            title="Copiar dezenas"
          >
            {copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
          </button>
          <button 
            type="button" 
            onClick={downloadPDF} 
            className="p-1.5 text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer" 
            title="Baixar PDF"
          >
            <FileDown size={16} />
          </button>
          <button 
            type="button" 
            onClick={handleShare} 
            className="p-1.5 text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer" 
            title="Compartilhar"
          >
            <Share2 size={16} />
          </button>
          <button 
            type="button" 
            onClick={() => onDelete(bet.id)} 
            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer" 
            title="Excluir aposta"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {/* Destaque de Acertos se houver conferência */}
      {drawnNumbers && drawnNumbers.length > 0 && (
        <div className="mb-3">
          {isLotofacil ? (() => {
            if (hitsCount === 15) {
              return (
                <div className="bg-gradient-to-r from-purple-600 via-fuchsia-600 to-pink-600 text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm animate-pulse">
                  <span className="flex items-center"><Award className="mr-1.5" size={16} /> 🏆 15 ACERTOS! PRÊMIO MÁXIMO DA LOTOFÁCIL!</span>
                  <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
                </div>
              );
            }
            if (hitsCount === 14) {
              return (
                <div className="bg-gradient-to-r from-fuchsia-600 to-pink-600 text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm">
                  <span className="flex items-center"><Award className="mr-1.5" size={16} /> ✨ 14 ACERTOS NA LOTOFÁCIL!</span>
                  <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
                </div>
              );
            }
            if (hitsCount === 13) {
              return (
                <div className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm">
                  <span className="flex items-center"><Award className="mr-1.5" size={16} /> 🎉 13 ACERTOS (R$ 30,00 FIXO)</span>
                  <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
                </div>
              );
            }
            if (hitsCount === 12) {
              return (
                <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm">
                  <span className="flex items-center"><Award className="mr-1.5" size={16} /> ⭐ 12 ACERTOS (R$ 12,00 FIXO)</span>
                  <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
                </div>
              );
            }
            if (hitsCount === 11) {
              return (
                <div className="bg-gradient-to-r from-teal-600 to-cyan-700 text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm">
                  <span className="flex items-center"><Award className="mr-1.5" size={16} /> 🟢 11 ACERTOS (R$ 6,00 FIXO)</span>
                  <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
                </div>
              );
            }
            return (
              <div className="bg-gray-50 border border-gray-200 text-gray-700 text-[11px] font-medium px-3 py-1 rounded-xl flex items-center justify-between">
                <span>{hitsCount} acertos no sorteio</span>
                <span className="text-[10px] text-gray-400">Sem premiação (mínimo 11)</span>
              </div>
            );
          })() : isMaisMilionaria ? (() => {
            const prize = (() => {
              if (hitsCount === 6 && trevosHitCount === 2) return { isWinner: true, title: '+MILIONÁRIA! FAIXA 1 (6 + 2 TREVOS)', color: 'from-yellow-500 to-amber-600' };
              if (hitsCount === 6) return { isWinner: true, title: `FAIXA 2 (6 + ${trevosHitCount} TREVOS)`, color: 'from-amber-600 to-yellow-600' };
              if (hitsCount === 5 && trevosHitCount === 2) return { isWinner: true, title: 'FAIXA 3 (5 + 2 TREVOS)', color: 'from-purple-600 to-indigo-600' };
              if (hitsCount === 5) return { isWinner: true, title: `FAIXA 4 (5 + ${trevosHitCount} TREVOS)`, color: 'from-indigo-600 to-blue-600' };
              if (hitsCount === 4 && trevosHitCount === 2) return { isWinner: true, title: 'FAIXA 5 (4 + 2 TREVOS)', color: 'from-emerald-600 to-teal-600' };
              if (hitsCount === 4) return { isWinner: true, title: `FAIXA 6 (4 + ${trevosHitCount} TREVOS)`, color: 'from-teal-600 to-cyan-600' };
              if (hitsCount === 3 && trevosHitCount === 2) return { isWinner: true, title: 'FAIXA 7 (3 + 2 TREVOS)', color: 'from-emerald-700 to-green-700' };
              if (hitsCount === 3 && trevosHitCount === 1) return { isWinner: true, title: 'FAIXA 8 (3 + 1 TREVO)', color: 'from-green-600 to-emerald-600' };
              if (hitsCount === 2 && trevosHitCount === 2) return { isWinner: true, title: 'FAIXA 9 (2 + 2 TREVOS)', color: 'from-teal-700 to-emerald-800' };
              if (hitsCount === 2 && trevosHitCount === 1) return { isWinner: true, title: 'FAIXA 10 (2 + 1 TREVO)', color: 'from-slate-700 to-slate-800' };
              return { isWinner: false, title: `${hitsCount} acertos e ${trevosHitCount} trevos`, color: '' };
            })();

            return prize.isWinner ? (
              <div className={`bg-gradient-to-r ${prize.color} text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm`}>
                <span className="flex items-center"><Award className="mr-1.5" size={16} /> {prize.title}</span>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
              </div>
            ) : (
              <div className="bg-gray-50 border border-gray-200 text-gray-700 text-[11px] font-medium px-3 py-1 rounded-xl flex items-center justify-between">
                <span>{hitsCount} {hitsCount === 1 ? 'acerto' : 'acertos'} e {trevosHitCount} {trevosHitCount === 1 ? 'trevo' : 'trevos'}</span>
                <span className="text-[10px] text-gray-400">Sem premiação</span>
              </div>
            );
          })() : (
            hitsCount >= 6 ? (
              <div className="bg-gradient-to-r from-yellow-500 to-amber-600 text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm">
                <span className="flex items-center"><Award className="mr-1.5" size={16} /> MEGA SENA! 6 ACERTOS!</span>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
              </div>
            ) : hitsCount === 5 ? (
              <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm">
                <span className="flex items-center"><Award className="mr-1.5" size={16} /> QUINA! 5 ACERTOS!</span>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
              </div>
            ) : hitsCount === 4 ? (
              <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black text-xs px-3 py-1.5 rounded-xl flex items-center justify-between shadow-sm">
                <span className="flex items-center"><Award className="mr-1.5" size={16} /> QUADRA! 4 ACERTOS!</span>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md">PREMIADO</span>
              </div>
            ) : (
              <div className="bg-gray-50 border border-gray-200 text-gray-700 text-[11px] font-medium px-3 py-1 rounded-xl flex items-center justify-between">
                <span>{hitsCount} {hitsCount === 1 ? 'acerto' : 'acertos'} no sorteio</span>
                <span className="text-[10px] text-gray-400">Sem premiação</span>
              </div>
            )
          )}
        </div>
      )}

      {/* Dezenas */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-3.5">
        {bet.numbers.map((n) => (
          <NumberBall 
            key={n} 
            num={n} 
            size="sm" 
            isSelected 
            isHit={drawnNumbers?.includes(n)} 
          />
        ))}

        {bet.trevos && bet.trevos.length > 0 && (
          <div className="flex items-center gap-1 ml-1.5 pl-2 border-l border-amber-300">
            <span className="text-[10px] font-bold text-amber-800 mr-0.5">Trevos:</span>
            {bet.trevos.map(t => {
              const isTrevoHit = drawnTrevos?.includes(t);
              return (
                <span 
                  key={t}
                  className={`w-7 h-7 rounded-lg font-black text-xs font-mono flex items-center justify-center transition-all ${
                    isTrevoHit
                      ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white ring-2 ring-emerald-400 shadow-md scale-105'
                      : 'bg-gradient-to-br from-amber-400 to-yellow-500 text-amber-950 shadow-xs border border-amber-500'
                  }`}
                  title={isTrevoHit ? `Trevo ${t} (ACERTOU!)` : `Trevo ${t}`}
                >
                  🍀{t}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Métricas estatísticas da aposta */}
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <div className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${sumBadge.color}`}>
          <Calculator size={13} />
          <span>Soma: {bet.sum}</span>
          <span className="text-[10px] opacity-75">({sumBadge.label})</span>
        </div>

        <div className="px-2.5 py-1 rounded-lg border border-emerald-100 bg-emerald-50/70 text-emerald-800 text-[11px] font-bold">
          {evenCount}P / {oddCount}I
        </div>

        <div className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
          !isLotofacil && bet.numbers.length > 6
            ? 'bg-cyan-50 text-cyan-900 border-cyan-200'
            : 'bg-gray-50 text-gray-600 border-transparent font-medium'
        }`}>
          {bet.numbers.length} dezenas
          {!isLotofacil && bet.numbers.length > 6 && (
            <span className="ml-1 text-[10px] opacity-85">
              ({combinations(bet.numbers.length, 6)} comb.)
            </span>
          )}
        </div>
      </div>

      {/* Badges da Análise Avançada e Métricas Matemáticas */}
      {bet.advancedMetrics && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3 text-[10px]">
          {bet.advancedMetrics.strategyUsed && (
            <span className={`px-2 py-0.5 rounded-md font-black border ${
              bet.advancedMetrics.strategyUsed === 'momentum' 
                ? 'bg-orange-50 text-orange-900 border-orange-300' 
                : bet.advancedMetrics.strategyUsed === 'cycle_delay'
                ? 'bg-blue-50 text-blue-900 border-blue-300'
                : bet.advancedMetrics.strategyUsed === 'cooccurrence'
                ? 'bg-indigo-50 text-indigo-900 border-indigo-300'
                : bet.advancedMetrics.strategyUsed === 'entropy_shannon'
                ? 'bg-purple-50 text-purple-900 border-purple-300'
                : bet.advancedMetrics.strategyUsed === 'hybrid_combinatorial'
                ? 'bg-cyan-50 text-cyan-900 border-cyan-300'
                : bet.advancedMetrics.strategyUsed === 'combinatorial_cover'
                ? 'bg-teal-50 text-teal-900 border-teal-300'
                : 'bg-emerald-50 text-emerald-900 border-emerald-300'
            }`}>
              {getStrategyMeta(bet.advancedMetrics.strategyUsed).badge}
            </span>
          )}
          {bet.advancedMetrics.hybridSeed !== undefined && (
            <span className="bg-cyan-50/70 text-cyan-800 border border-cyan-200 px-2 py-0.5 rounded-md font-mono font-bold">
              Seed: {bet.advancedMetrics.hybridSeed}
            </span>
          )}
          {bet.advancedMetrics.duqueName && (
            <span className="bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-md font-bold">
              ✨ {bet.advancedMetrics.duqueName}
            </span>
          )}
          {bet.advancedMetrics.shannonEntropy !== undefined && (
            <span className="bg-violet-50 text-violet-800 border border-violet-200 px-2 py-0.5 rounded-md font-semibold">
              H: {bet.advancedMetrics.shannonEntropy} bits ({bet.advancedMetrics.entropyLabel || 'Ideal'})
            </span>
          )}
          {bet.advancedMetrics.hasHighPressureDezena && (
            <span className="bg-rose-50 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-md font-bold">
              ⚡ Pressão Z &gt; 1.35
            </span>
          )}
          <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-md font-semibold">
            Primos: {bet.advancedMetrics.primesCount}
          </span>
          <span className="bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 rounded-md font-semibold">
            Moldura: {bet.advancedMetrics.frameCount} / Centro: {bet.advancedMetrics.centerCount}
          </span>
          {bet.advancedMetrics.paretoCount > 0 && (
            <span className="bg-purple-50 text-purple-800 border border-purple-200 px-2 py-0.5 rounded-md font-semibold">
              Pareto: {bet.advancedMetrics.paretoCount}
            </span>
          )}
          {bet.advancedMetrics.cycleMissingCount > 0 && (
            <span className="bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 rounded-md font-semibold">
              Ciclo: {bet.advancedMetrics.cycleMissingCount}
            </span>
          )}
          {bet.advancedMetrics.chiSquareConformity !== undefined && (
            <span className="bg-cyan-50 text-cyan-800 border border-cyan-200 px-2 py-0.5 rounded-md font-semibold">
              χ²: {bet.advancedMetrics.chiSquareConformity}%
            </span>
          )}
          {bet.advancedMetrics.advancedScore !== undefined && (
            <span className="bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-md font-bold ml-auto">
              {bet.advancedMetrics.advancedScore}% Analítico
            </span>
          )}
        </div>
      )}

      {/* Justificativa / Fundamento */}
      <div className="flex-grow">
        {bet.reasoning && (
          <p className="text-[11px] text-gray-600 bg-gray-50/70 p-2.5 rounded-xl border border-gray-100 leading-relaxed mb-3">
            {bet.reasoning}
          </p>
        )}

        {/* Relatório Histórico Conjunto: Ternos C(n,3) & Quadras C(n,4) (Mega-Sena) */}
        {megaJointReport && (
          <div className={`mb-3 rounded-xl border p-2.5 sm:p-3 space-y-2.5 ${
            megaJointReport.quadras.unseen === megaJointReport.quadras.total
              ? 'bg-emerald-50/50 border-emerald-200/90'
              : megaJointReport.quadras.reincident > 0
              ? 'bg-rose-50/40 border-rose-200/90'
              : 'bg-amber-50/40 border-amber-200/90'
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <Grid3X3 size={13} className="text-emerald-700" />
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-800">
                  Histórico: Ternos &amp; Quadras
                </span>
                <span className="text-[10px] font-semibold text-slate-500">
                  ({megaJointReport.totalDrawsAnalyzed.toLocaleString('pt-BR')} conc.)
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {megaJointReport.scoreBreakdown.enabled && (
                  <span className="px-1.5 py-0.5 rounded-md text-[9px] font-mono font-bold bg-cyan-50 text-cyan-900 border border-cyan-200">
                    Score T/Q: {megaJointReport.scoreBreakdown.historicalTotalScore >= 0 ? '+' : ''}
                    {megaJointReport.scoreBreakdown.historicalTotalScore.toFixed(1)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowRepeatedQuads(prev => !prev)}
                  className="text-[10px] font-bold text-slate-700 hover:text-slate-950 flex items-center gap-0.5 cursor-pointer bg-white/80 px-2 py-0.5 rounded-md border border-slate-200"
                >
                  <span>{showRepeatedQuads ? 'Ocultar grupos' : 'Detalhar grupos'}</span>
                  {showRepeatedQuads ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              </div>
            </div>

            {/* Bloco Duplo: Ternos C(n,3) + Quadras C(n,4) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
              {/* Ternos */}
              <div className="bg-white/90 rounded-lg p-2 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-800">Ternos ({megaJointReport.ternos.total})</span>
                  <span className="font-mono text-[9px] text-slate-500">
                    Média: {megaJointReport.ternos.avgHistoricalFrequency.toFixed(2)}x • Rec({megaJointReport.recentWindowSize}c): {megaJointReport.ternos.recentHitsCount}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center">
                  <div className="bg-emerald-50 rounded p-1 border border-emerald-200 text-emerald-900">
                    <span className="text-[8px] font-bold uppercase block">Inéd.</span>
                    <strong className="text-xs font-black tabular-nums">{megaJointReport.ternos.unseen}</strong>
                  </div>
                  <div className="bg-amber-50 rounded p-1 border border-amber-200 text-amber-900">
                    <span className="text-[8px] font-bold uppercase block">1x</span>
                    <strong className="text-xs font-black tabular-nums">{megaJointReport.ternos.once}</strong>
                  </div>
                  <div className="bg-rose-50 rounded p-1 border border-rose-200 text-rose-900">
                    <span className="text-[8px] font-bold uppercase block">2+x</span>
                    <strong className="text-xs font-black tabular-nums">{megaJointReport.ternos.reincident}</strong>
                  </div>
                  <div className="bg-slate-50 rounded p-1 border border-slate-200 text-slate-800">
                    <span className="text-[8px] font-bold uppercase block">{megaJointReport.ternos.highFreqThreshold}+x</span>
                    <strong className="text-xs font-black tabular-nums">{megaJointReport.ternos.highFrequency}</strong>
                  </div>
                </div>
              </div>

              {/* Quadras */}
              <div className="bg-white/90 rounded-lg p-2 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-800">Quadras ({megaJointReport.quadras.total})</span>
                  <span className="font-mono text-[9px] text-slate-500">
                    Média: {megaJointReport.quadras.avgHistoricalFrequency.toFixed(3)}x • Rec({megaJointReport.recentWindowSize}c): {megaJointReport.quadras.recentHitsCount}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center">
                  <div className="bg-emerald-50 rounded p-1 border border-emerald-200 text-emerald-900">
                    <span className="text-[8px] font-bold uppercase block">Inéd.</span>
                    <strong className="text-xs font-black tabular-nums">{megaJointReport.quadras.unseen}</strong>
                  </div>
                  <div className="bg-amber-50 rounded p-1 border border-amber-200 text-amber-900">
                    <span className="text-[8px] font-bold uppercase block">1x</span>
                    <strong className="text-xs font-black tabular-nums">{megaJointReport.quadras.once}</strong>
                  </div>
                  <div className="bg-rose-50 rounded p-1 border border-rose-200 text-rose-900">
                    <span className="text-[8px] font-bold uppercase block">2+x</span>
                    <strong className="text-xs font-black tabular-nums">{megaJointReport.quadras.reincident}</strong>
                  </div>
                  <div className="bg-slate-50 rounded p-1 border border-slate-200 text-slate-800">
                    <span className="text-[8px] font-bold uppercase block">Já saíram</span>
                    <strong className="text-xs font-black tabular-nums">{megaJointReport.quadras.once + megaJointReport.quadras.reincident}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Lista Detalhada de Grupos (Ternos e Quadras com datas/concursos/intervalos) */}
            {showRepeatedQuads && (
              <div className="pt-2 border-t border-slate-200/80 space-y-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDetailTab('quadras')}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black cursor-pointer border ${
                      detailTab === 'quadras' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    Quadras ({megaJointReport.quadras.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('ternos')}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black cursor-pointer border ${
                      detailTab === 'ternos' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    Ternos ({megaJointReport.ternos.total})
                  </button>
                </div>

                <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                  {(detailTab === 'quadras' ? megaJointReport.quadraDetails : megaJointReport.tripleDetails)?.map(item => (
                    <div
                      key={item.numbers.join('-')}
                      className={`flex flex-wrap items-center justify-between gap-1.5 px-2 py-1 rounded-lg border text-[10px] ${
                        item.occurrences === 0
                          ? 'bg-white text-slate-700 border-slate-200'
                          : item.occurrences >= 2
                          ? 'bg-rose-50 text-rose-950 border-rose-200'
                          : 'bg-amber-50 text-amber-950 border-amber-200'
                      }`}
                    >
                      <span className="font-mono font-black">
                        {item.numbers.map(n => n.toString().padStart(2, '0')).join('-')}
                      </span>
                      <span className="text-[9px] font-semibold">
                        {item.occurrences === 0
                          ? 'Inédita (0x)'
                          : `${item.occurrences}x (${item.distinctContests} conc. • ${item.repetitionsBeyondFirst} rep.) • 1ª #${item.firstOccurrenceContest} (${item.firstOccurrenceDate}) • Últ. #${item.lastOccurrenceContest} (${item.lastOccurrenceDate}) • Δ ${item.intervalSinceLastOccurrence}c`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Indicador de Reincidência Histórica de Quadras (+Milionária) */}
        {quadraStats && quadraStats.totalQuadsInGame > 0 && (
          <div className={`mb-3 rounded-xl border p-2.5 sm:p-3 space-y-2 ${
            quadraStats.appearedCount === 0
              ? 'bg-emerald-50/60 border-emerald-200/90'
              : quadraStats.appearedTwiceOrMoreCount > 0
              ? 'bg-rose-50/50 border-rose-200/90'
              : 'bg-amber-50/50 border-amber-200/90'
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <Grid3X3
                  size={13}
                  className={
                    quadraStats.appearedCount === 0
                      ? 'text-emerald-600'
                      : quadraStats.appearedTwiceOrMoreCount > 0
                      ? 'text-rose-600'
                      : 'text-amber-600'
                  }
                />
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-800">
                  Reincidência de Quadras
                </span>
                <span className="text-[10px] font-semibold text-slate-500">
                  ({quadraStats.totalQuadsInGame} quadras • {quadraStats.totalDrawsAnalyzed.toLocaleString('pt-BR')} conc.)
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-black border ${
                    quadraStats.appearedCount === 0
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      : quadraStats.appearedTwiceOrMoreCount > 0
                      ? 'bg-rose-100 text-rose-800 border-rose-300'
                      : 'bg-amber-100 text-amber-800 border-amber-300'
                  }`}
                >
                  {quadraStats.appearedCount === 0
                    ? '100% Inéditas'
                    : `${quadraStats.appearedCount}/${quadraStats.totalQuadsInGame} já sorteadas`}
                </span>

                {quadraStats.repeatedQuadsSample.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowRepeatedQuads(prev => !prev)}
                    className="text-[10px] font-bold text-slate-600 hover:text-slate-900 flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>{showRepeatedQuads ? 'Ocultar' : 'Detalhar'}</span>
                    {showRepeatedQuads ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5 text-center">
              <div className={`rounded-lg p-1.5 border ${
                quadraStats.appearedCount > 0
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-white/90 border-slate-200 text-slate-600'
              }`}>
                <p className="text-[9px] font-bold uppercase tracking-tight leading-tight">Já saíram</p>
                <p className="text-sm font-black tabular-nums">{quadraStats.appearedCount}</p>
              </div>
              <div className={`rounded-lg p-1.5 border ${
                quadraStats.appearedOnceCount > 0
                  ? 'bg-orange-50 border-orange-200 text-orange-900'
                  : 'bg-white/90 border-slate-200 text-slate-600'
              }`}>
                <p className="text-[9px] font-bold uppercase tracking-tight leading-tight">1 vez</p>
                <p className="text-sm font-black tabular-nums">{quadraStats.appearedOnceCount}</p>
              </div>
              <div className={`rounded-lg p-1.5 border ${
                quadraStats.appearedTwiceOrMoreCount > 0
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-white/90 border-slate-200 text-slate-600'
              }`}>
                <p className="text-[9px] font-bold uppercase tracking-tight leading-tight">2+ vezes</p>
                <p className="text-sm font-black tabular-nums">{quadraStats.appearedTwiceOrMoreCount}</p>
              </div>
              <div className={`rounded-lg p-1.5 border ${
                quadraStats.unseenCount === quadraStats.totalQuadsInGame
                  ? 'bg-emerald-100/80 border-emerald-300 text-emerald-950'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              }`}>
                <p className="text-[9px] font-bold uppercase tracking-tight leading-tight">Inéditas</p>
                <p className="text-sm font-black tabular-nums">{quadraStats.unseenCount}</p>
              </div>
            </div>

            {showRepeatedQuads && quadraStats.repeatedQuadsSample.length > 0 && (
              <div className="pt-1 border-t border-slate-200/70 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {quadraStats.repeatedQuadsSample.map((q) => {
                  const label = q.numbers.map(n => n.toString().padStart(2, '0')).join('-');
                  return (
                    <span
                      key={label}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border ${
                        q.occurrences >= 2
                          ? 'bg-rose-100 text-rose-900 border-rose-300'
                          : 'bg-white text-slate-800 border-amber-300'
                      }`}
                    >
                      <span>{label}</span>
                      <span className="font-sans text-[9px] font-black opacity-85">({q.occurrences}x)</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Comparação Automática com Concursos Passados */}
        {pastComparison && pastComparison.bestMatch && (
          <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1">
                <History size={12} className={isLotofacil ? 'text-purple-600' : isMaisMilionaria ? 'text-amber-600' : 'text-emerald-600'} />
                Comparação em Jogos Passados ({pastComparison.totalContestsChecked} concursos)
              </span>
              {pastComparison.notableMatches.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowAllPastMatches(prev => !prev)}
                  className="text-[10px] font-bold text-slate-600 hover:text-slate-900 flex items-center gap-0.5 cursor-pointer"
                >
                  <span>{showAllPastMatches ? 'Ocultar lista' : `Ver ${pastComparison.notableMatches.length} concursos`}</span>
                  {showAllPastMatches ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              )}
            </div>

            {(() => {
              const best = pastComparison.bestMatch;
              const isHighTier = isLotofacil ? best.hits >= 11 : best.hits >= 4;
              const isMidTier = isLotofacil ? best.hits >= 10 : best.hits === 3;
              const tierLabel = isLotofacil
                ? (best.hits >= 11 ? `${best.hits} Acertos` : `${best.hits} dezenas`)
                : best.hits >= 6
                ? 'Sena (6 dezenas)'
                : best.hits === 5
                ? 'Quina (5 dezenas)'
                : best.hits === 4
                ? 'Quadra (4 dezenas)'
                : best.hits === 3
                ? 'Terno (3 dezenas)'
                : `${best.hits} ${best.hits === 1 ? 'dezena' : 'dezenas'}`;

              return (
                <div
                  className={`rounded-lg px-2.5 py-2 border flex flex-col gap-1.5 ${
                    isHighTier
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : isMidTier
                      ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Target size={13} className={isHighTier ? 'text-emerald-600' : isMidTier ? 'text-amber-600' : 'text-slate-500'} />
                      <span className="text-[11px] font-black">
                        Concurso #{best.contest} ({best.date})
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                          isHighTier
                            ? 'bg-emerald-600 text-white'
                            : isMidTier
                            ? 'bg-amber-500 text-amber-950'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {tierLabel}
                        {isMaisMilionaria && best.trevosHits !== undefined ? ` + ${best.trevosHits} trevo(s)` : ''}
                      </span>
                    </div>

                    {onSelectContest && (
                      <button
                        type="button"
                        onClick={() => onSelectContest(best.contest)}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                          selectedContestNumber === best.contest
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {selectedContestNumber === best.contest ? 'Em conferência' : `Conferir #${best.contest}`}
                      </button>
                    )}
                  </div>

                  {best.matchedNumbers.length > 0 && (
                    <div className="text-[10px] font-medium flex flex-wrap items-center gap-1">
                      <span className="opacity-75">Dezenas acertadas:</span>
                      <span className="font-mono font-bold">
                        {best.matchedNumbers.map(n => n.toString().padStart(2, '0')).join(' - ')}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

            {showAllPastMatches && pastComparison.notableMatches.length > 0 && (
              <div className="space-y-1 max-h-44 overflow-y-auto pr-1 pt-0.5">
                {pastComparison.notableMatches.map((m) => (
                  <div
                    key={m.contest}
                    className="flex flex-wrap items-center justify-between gap-2 text-[10px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-black text-slate-800">Concurso #{m.contest}</span>
                      <span className="text-slate-400">({m.date})</span>
                      <span className="font-bold text-emerald-700">
                        • {m.hits} {m.hits === 1 ? 'dezena' : 'dezenas'}
                        {isMaisMilionaria && m.trevosHits !== undefined ? ` (+${m.trevosHits} tr.)` : ''}
                      </span>
                      {m.matchedNumbers.length > 0 && (
                        <span className="font-mono text-slate-600">
                          [{m.matchedNumbers.map(n => n.toString().padStart(2, '0')).join(', ')}]
                        </span>
                      )}
                    </div>
                    {onSelectContest && (
                      <button
                        type="button"
                        onClick={() => onSelectContest(m.contest)}
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border cursor-pointer ${
                          selectedContestNumber === m.contest
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {selectedContestNumber === m.contest ? 'Ativo' : 'Conferir'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Histórico Histórico / Análise IA */}
      {!bet.analysis ? (
        <button 
          type="button"
          onClick={() => onAnalyze(bet.id)}
          disabled={isAnalyzing}
          className="mt-2 w-full flex items-center justify-center space-x-2 py-2 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold hover:bg-emerald-100 active:scale-[0.99] transition-all disabled:opacity-50"
        >
          {isAnalyzing ? (
            <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-emerald-700"></div>
          ) : (
            <Activity size={14} className="text-emerald-600" />
          )}
          <span>VERIFICAR HISTÓRICO DE PREMIAÇÃO</span>
        </button>
      ) : (
        <div className="mt-3 pt-3 border-t border-emerald-100">
          <div className="grid grid-cols-4 gap-1.5 text-center mb-2">
            {[
              { label: 'Sena', val: bet.analysis.matchCounts.sena, c: 'text-amber-700 bg-amber-50 border-amber-200' },
              { label: 'Quina', val: bet.analysis.matchCounts.quina, c: 'text-blue-700 bg-blue-50 border-blue-200' },
              { label: 'Quadra', val: bet.analysis.matchCounts.quadra, c: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
              { label: 'Terno', val: bet.analysis.matchCounts.terno, c: 'text-purple-700 bg-purple-50 border-purple-200' }
            ].map(i => (
              <div key={i.label} className={`rounded-lg p-1.5 border ${i.c}`}>
                <p className="text-[9px] font-bold uppercase tracking-tight">{i.label}</p>
                <p className="text-sm font-black">{i.val}</p>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-gray-500 italic leading-snug">"{bet.analysis.details}"</p>
        </div>
      )}
    </div>
  );
};

export default BetCard;

