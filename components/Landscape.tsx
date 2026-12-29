import {useId} from 'react';

export function Mark() {
  return <svg width="34" height="34" viewBox="0 0 40 40" fill="#f5ca76" aria-hidden>
    <path d="M20 0 24 16 40 20 24 24 20 40 16 24 0 20 16 16Z"/>
    <path d="M6 6 18 13 13 18ZM34 6 27 18 22 13ZM34 34 22 27 27 22ZM6 34 13 22 18 27Z"/>
  </svg>;
}

function Pines({x,y,count,scale,color,slope=0}:{x:number;y:number;count:number;scale:number;color:string;slope?:number}) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`} fill={color}>
    {Array.from({length:count},(_,i)=>
      <path key={i} transform={`translate(${i*11} ${i*slope}) scale(${0.46+((i*47)%13)/15})`}
        d="M0 -60 -6 -39 -3 -41 -10 -26 -5 -28 -14 -11 -7 -13 -16 1 -1 -1 -1 10 1 10 1 -1 16 1 7 -13 14 -11 5 -28 10 -26 3 -41 6 -39Z"/>)}
  </g>;
}

export function Landscape() {
  const prefix=useId().replace(/[^a-z0-9]/gi,'');
  const url=(name:string)=>'url(#'+prefix+name+')';
  return <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden>
    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1100 240" preserveAspectRatio="xMaxYMid slice">
      <defs>
        <linearGradient id={prefix+'sky'} x2="0" y2="1">
          <stop stopColor="#6aadaa"/><stop offset=".35" stopColor="#f2c582"/><stop offset=".65" stopColor="#fbdd9d"/>
        </linearGradient>
        <radialGradient id={prefix+'glow'}>
          <stop stopColor="#fff3a3"/><stop offset="1" stopColor="#ffbc52" stopOpacity="0"/>
        </radialGradient>
        <linearGradient id={prefix+'lake'} x2=".1" y2="1">
          <stop stopColor="#fbc57f"/><stop offset=".55" stopColor="#80b6a8"/><stop offset="1" stopColor="#24686a"/>
        </linearGradient>
        <linearGradient id={prefix+'shade'}>
          <stop stopColor="#0b3937"/><stop offset=".35" stopColor="#0b3937" stopOpacity=".97"/>
          <stop offset=".7" stopColor="#0b3937" stopOpacity="0"/>
        </linearGradient>
        <filter id={prefix+'grain'}>
          <feTurbulence type="fractalNoise" baseFrequency=".57" numOctaves="3" stitchTiles="stitch"/>
        </filter>
      </defs>
      <path fill={url('sky')} d="M0 0H1100V240H0Z"/>
      <circle cx="876" cy="82" r="170" fill={url('glow')}/>
      <circle cx="876" cy="82" r="36" fill="#fff2b7"/>
      <g fill="#fff2c5" opacity=".56">
        <path d="M495 46 623 39 664 40 687 34 742 31 701 39 791 41 679 46Z"/>
        <path d="M860 68 949 57 972 58 1039 53 995 62 1069 62 952 66Z"/>
        <path d="M737 94 814 90 844 93 906 95 806 97Z"/>
      </g>
      <path fill="#c39771" d="M490 150 638 55 699 108 747 81 783 103 805 100 859 124 941 86 966 92 1030 48 1100 85V179H490Z"/>
      <path fill="#f4c991" d="M749 83 710 117 762 96 756 105 789 119ZM1030 48 1004 81 1003 70 961 108 987 77Z"/>
      <path fill="#608b84" d="M485 190 603 81 625 77 678 33 713 72 727 79 753 110 777 115 827 144 888 130 918 115 933 117 997 80 1014 80 1067 37 1100 60V190Z"/>
      <path fill="#f9d8a7" d="M678 33 714 73 726 78 752 108 704 81 693 63 696 76 672 58 651 69ZM1067 37 1048 67 1039 64 1027 84 1014 80Z"/>
      <path fill="#417a77" d="M678 33 647 86 629 92 607 130 530 147 602 82 625 77ZM1067 37 1100 60V147H891L949 126 1006 102Z"/>
      <path fill="#326965" d="M440 107 523 66 608 104 635 104 678 129 718 125 811 158 892 150 965 127 1005 130 1100 77V202H440Z"/>
      <path fill={url('lake')} d="M420 158H1100V240H420Z"/>
      <path fill="#ffe0a3" d="M846 159H904L877 162 910 163 852 166 872 169 836 172H906L865 176 883 180 828 182 908 185 863 188 897 191 848 195 897 199 824 204 875 206 844 209 906 211 886 215 923 219 793 218 819 214 790 211 821 206 803 199 859 198 814 196 858 190 802 185 845 182 825 179 867 174 834 171Z" opacity=".75"/>
      <path fill="#245859" d="M946 155 1006 136 1100 108V177L883 172 958 165 915 162Z"/>
      <Pines x={931} y={162} count={47} scale={.35} color="#245859" slope={-2.8}/>
      <path fill="#174f4d" d="M444 84 637 143 695 150 748 172 816 179 636 186 781 200 528 239H444Z"/>
      <Pines x={573} y={132} count={39} scale={.52} color="#174f4d" slope={2.36}/>
      <g fill="#0d3838">
        <path d="M423 102 520 129 638 170 715 206 810 240H423ZM812 240 952 205 1039 179 1100 147V240Z"/>
        <Pines x={506} y={131} count={20} scale={1.22} color="#0d3838" slope={4.8}/>
        <Pines x={927} y={216} count={15} scale={1.22} color="#0d3838" slope={-3.3}/>
      </g>
      <Pines x={1031} y={211} count={4} scale={2.32} color="#092f31" slope={-2}/>
      <Pines x={576} y={208} count={5} scale={2.06} color="#092f31" slope={1}/>
      <path d="M780 55q8 0 12 6 3-7 11-8M811 40q5 0 8 4 2-5 7-6M748 69q4 0 7 4 2-4 7-5" stroke="#254847" strokeWidth="1.8" strokeLinecap="round" fill="none"/>
      <path d="M0 0H1100V240H0Z" fill={url('shade')}/>
      <path d="M0 0H1100V240H0Z" filter={url('grain')} opacity=".09"/>
    </svg>
    <div className="absolute inset-0 bg-gradient-to-r from-[#0b3735] via-[#0b3735]/65 to-transparent lg:hidden"/>
  </div>;
}
