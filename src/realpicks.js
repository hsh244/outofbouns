/* =========================================================
   실제 NBA 미래 지명권 현황 (2.29) — RealGM "NBA Future Draft Picks By Team" (2026-12-12 확인)
   새 게임을 시작할 때만 쓴다. 적힌 것 말고는 모두 원래 팀 소유.

   적는 법 (팀은 게임 ID: BKN GSS NYB LAG LAO NOH SAL PHI UTA …)
     'NYB>BKN'                       뉴욕 지명권 → 브루클린
     'NYB:1-16>BKN,17-30>NOH'        순번 따라 주인이 다름 (2라운드는 31~60 번호 그대로)
     'G:DAL,HOU,PHX>HOU,HOU,NOH'     세 팀 지명권을 순번 순으로 줄 세워 1등→HOU, 2등→HOU, 3등→NOH
     'LAG>-'                         몰수 (그 순번은 없음)
     'BOS!'                          동결 (거래 불가, 원래 팀이 씀)

   근사(실제보다 단순하게 바꾼 것)
     - "~이면/아니면", "아직 넘기지 않았다면" 같은 조건은 가장 그럴듯한 한 경우로 고정
     - 4팀 이상이 얽힌 스왑 사슬은 '순번 순 줄 세우기' 한 번으로 줄임
     - 그룹 안 일부 팀의 보호(예: DEN 1-5, UTA 1-5 불가)는 무시
   ========================================================= */
(function (root) {
  'use strict';
  const RealPicks = {
    source: 'RealGM 2026-12-12',
    years: {
      '2027-1': [
        'ATL>SAL', 'G:MIL,NOH>NOH,ATL', 'G:HOU,BKN>HOU,BKN', 'PHX>HOU', 'NYB:1-16>BKN,17-30>NOH',
        'DAL:1-2>DAL,3-30>CHA', 'MIA:1-14>MIA,15-30>CHA', 'G:CLE,MIN,UTA>MEM,UTA,PHX',
        'G:DEN,OKC,LAG,TOR>OKC,OKC,LAG,TOR', 'LAO:1-4>LAO,5-30>MEM', 'SAL:1-16>SAC,17-30>OKC',
      ],
      '2027-2': [
        'ATL:31-55>ATL,56-60>DAL', 'G:BOS,ORL>UTA,PHX', 'G:BKN,DAL>WAS,MIL', 'CHA>SAC', 'CHI>OKC', 'CLE>CHI',
        'DEN>UTA', 'G:GSS,PHX>PHI,WAS', 'G:OKC,HOU,IND,MIA>PHI,NOH,NYB,SAL', 'SAL>MIA', 'G:NOH,POR>CHA,POR',
        'UTA>IND', 'LAG>UTA', 'LAO>NOH', 'MEM>CHA', 'MIN>POR', 'PHI>WAS', 'WAS>NYB',
      ],
      '2028-1': [
        'G:UTA,CLE,LAO,ATL>UTA,LAO,ATL,CLE', 'G:SAL,BOS>SAL,BOS', 'LAG:1-16>LAG,17-30>BOS', 'PHI:1-8>PHI,9-30>BKN',
        'G:BKN,PHX,NYB>BKN,NYB,PHX', 'G:POR,MIL>POR,MIL', 'G:CHA,MIN>CHA,MIN', 'G:OKC,DAL>OKC,DAL', 'ORL>POR',
      ],
      '2028-2': [
        'ATL>BKN', 'BOS:31-45>BOS,46-60>NYB', 'G:GSS,MIL,OKC>BOS,PHI,PHI', 'BKN>NOH', 'G:CHA,LAG>CHA,DET',
        'G:CHI,IND,PHX>CHI,IND,NYB', 'CLE>UTA', 'DAL>LAG', 'DEN:31-33>DEN,34-60>WAS', 'MIN>DEN', 'DET:31-55>DET,56-60>PHI',
        'HOU>CHA', 'G:LAO,WAS>ORL,WAS', 'MEM>BKN', 'NOH>SAL', 'ORL>CHA', 'SAC>POR', 'UTA>SAC', 'NYB>UTA', 'MIA>DET',
      ],
      '2029-1': [
        'G:BOS,POR,MIL>POR,WAS,POR', 'G:UTA,CLE,MIN>UTA,UTA,CHA', 'CHA>PHX', 'G:DAL,HOU,PHX>HOU,HOU,NOH',
        'IND>-', 'G:PHI,LAG>PHI,LAG', 'LAO>DAL', 'G:MEM,ORL>MEM,ORL', 'NYB>BKN',
      ],
      '2029-2': [
        'G:ATL,MIA>CHA,OKC', 'BOS>OKC', 'CLE>ATL', 'DAL>BKN', 'DEN>CHA', 'G:DET,MIL,NYB>DET,DET,CHI', 'GSS>BKN',
        'HOU>MEM', 'G:IND,WAS>IND,POR', 'LAG>SAL', 'LAO>MEM', 'MEM>BKN', 'MIN>CHA', 'NOH>SAL', 'PHX>NYB', 'POR>MEM', 'SAC>NYB',
      ],
      '2030-1': [
        'G:SAL,DAL,MIN>SAL,MIN,DAL', 'GSS:1-20>GSS,21-30>MEM', 'LAG>-', 'G:UTA,LAO>UTA,LAO', 'G:WAS,MEM,PHX>WAS,MEM,PHX',
        'G:POR,MIL,MIA>POR,MIL,MIA', 'ORL>MEM',
      ],
      '2030-2': [
        'ATL>OKC', 'BOS>BKN', 'CHA:31-55>CHA,56-60>BOS', 'CLE>SAL', 'DAL>BKN', 'G:DEN,HOU,MIA>MEM,OKC,OKC', 'GSS>MEM',
        'G:CHI,IND>CHI,IND', 'G:LAG,UTA>CHA,UTA', 'LAO>BKN', 'MEM:31-50>MEM,51-60>MIN', 'MIL>ORL', 'MIN>SAC',
        'G:ORL,NOH>ORL,NOH', 'NYB>ATL', 'PHI>NYB', 'G:PHX,POR,WAS>BOS,PHI,WAS', 'SAC>SAL', 'TOR>LAG',
      ],
      '2031-1': [
        'NYB>BKN', 'CLE>DEN', 'LAG>-', 'TOR>LAG', 'LAO>UTA', 'PHX>MEM', 'MIA>MIL', 'MIN>SAC', 'PHI>BOS', 'G:SAL,SAC>SAL,SAC',
      ],
      '2031-2': [
        'G:ATL,HOU>OKC,HOU', 'G:BOS,CLE>UTA,BOS', 'LAO>BKN', 'MIL>CHA', 'PHX>CHA', 'DEN>CHI', 'DAL>DET', 'DET>OKC',
        'G:GSS,MIN>CHI,DET', 'NYB>CHI', 'G:IND,MIA,MEM>WAS,MEM,IND', 'G:NOH,ORL>ORL,OKC', 'SAC>DEN', 'TOR>NOH', 'WAS>LAO',
      ],
      '2032-1': ['BOS!', 'DEN>BKN', 'LAG>-', 'MIN!', 'PHX!'], // 2.51: LAG>- (NBA 징계 2026-09-02, 2029~2033 몰수 — RealGM 목록에서 빠져 있었음)
      '2032-2': [
        'ATL>OKC', 'CLE>UTA', 'DAL>NYB', 'DEN>BKN', 'GSS:31-50>GSS,51-60>MEM', 'G:HOU,PHX>CHI,PHX', 'LAO>OKC',
        'G:MEM,UTA,PHI>MEM,WAS,PHI', 'MIA>BKN', 'MIL>CHA', 'MIN>CHA', 'SAC>DEN', 'TOR>BKN', 'WAS>LAO',
      ],
      '2033-1': ['CLE!', 'LAG>-', 'TOR>LAG', 'LAO>UTA', 'MIA>MIL', 'MIN>CHA', 'PHX>CHA'],
      '2033-2': ['HOU>CHA', 'MIA>MIL', 'MIN>CHA', 'NOH>PHX', 'OKC>MEM', 'PHX>NYB', 'SAC>ATL', 'TOR>LAG', 'WAS>MEM', 'DAL>WAS'],
    },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = RealPicks;
  else root.RealPicks = RealPicks;
})(typeof globalThis !== 'undefined' ? globalThis : this);
