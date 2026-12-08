'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Player } from '@/hooks/useGameManager';
import { Check, Search, X } from 'lucide-react';

interface AttendancePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  players: Player[];
  onConfirm: (attendingIds: string[]) => void;
}

function getSkillColor(level?: string): string {
  switch (level) {
    case 'S':
      return 'bg-red-100 text-red-800';
    case 'A':
      return 'bg-orange-100 text-orange-800';
    case 'B':
      return 'bg-yellow-100 text-yellow-800';
    case 'C':
      return 'bg-blue-100 text-blue-800';
    case 'D':
      return 'bg-green-100 text-green-800';
    case 'E':
      return 'bg-gray-100 text-gray-800';
    default:
      return 'bg-gray-100 text-gray-800';
  }
}

function getGenderIcon(gender?: 'male' | 'female'): string {
  if (!gender) return '👤';
  return gender === 'male' ? '♂️' : '♀️';
}

export default function AttendancePickerModal({ isOpen, onClose, players, onConfirm }: AttendancePickerModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  // 열릴 때 한 번만 현재 참석자로 초기화한다. players를 의존성에 넣으면 보드의 실시간 갱신마다
  // 고르던 선택이 처음 상태로 되돌아간다.
  const playersRef = useRef(players);
  const prevSelectedCount = useRef(0);
  // 열 때의 참석자. 확정 시 이 기준과 달라진 것(내가 바꾼 것)만 지금 참석 상태에 얹는다.
  const initialIdsRef = useRef<Set<string>>(new Set());
  playersRef.current = players;
  useEffect(() => {
    if (isOpen) {
      const initial = playersRef.current.filter((p) => p.attending).map((p) => p.id);
      initialIdsRef.current = new Set(initial);
      setSelectedIds(new Set(initial));
      setSearch('');
      // 처음 채워진 칩은 "새로 고른 것"이 아니므로 맨 앞부터 보이게 둔다.
      prevSelectedCount.current = initial.length;
    }
  }, [isOpen]);

  // 상단 칩 — 고른 순서대로(Set 삽입 순서) 보여주고, 새로 고르면 끝으로 스크롤한다.
  const selectedPlayers = useMemo(() => {
    const byId = new Map(players.map((p) => [p.id, p]));
    return Array.from(selectedIds)
      .map((id) => byId.get(id))
      .filter((p): p is Player => p !== undefined);
  }, [players, selectedIds]);
  const chipRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = chipRowRef.current;
    if (row && selectedPlayers.length > prevSelectedCount.current) row.scrollLeft = row.scrollWidth;
    prevSelectedCount.current = selectedPlayers.length;
  }, [selectedPlayers.length]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? players.filter((p) => p.name.toLowerCase().includes(q)) : players;
    return [...list].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [players, search]);

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(filtered.map((p) => p.id)));
  };

  const deselectAll = () => {
    const keepIds = new Set(
      players.filter((p) => !filtered.some((f) => f.id === p.id) && selectedIds.has(p.id)).map((p) => p.id),
    );
    setSelectedIds(keepIds);
  };

  // onConfirm은 넘긴 목록을 참석자 전체로 보고 나머지를 미참석으로 바꾼다. 열려 있는 동안 다른 운영진이
  // 참석 처리·등록한 사람을 덮어쓰지 않도록, 지금 참석 상태에 내가 더하고 뺀 사람만 반영해 넘긴다.
  const handleConfirm = () => {
    const initial = initialIdsRef.current;
    const next = new Set(players.filter((p) => p.attending).map((p) => p.id));
    selectedIds.forEach((id) => {
      if (!initial.has(id)) next.add(id);
    });
    initial.forEach((id) => {
      if (!selectedIds.has(id)) next.delete(id);
    });
    onConfirm(Array.from(next));
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg h-[min(85dvh,40rem)] flex flex-col">
        <DialogHeader>
          <DialogTitle>오늘 참석자 선택 ({selectedIds.size}명)</DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="이름 검색"
              className="pl-8 h-9"
            />
          </div>
          <Button variant="outline" size="sm" onClick={selectAll} className="text-xs">
            전체 선택
          </Button>
          <Button variant="ghost" size="sm" onClick={deselectAll} className="text-xs">
            해제
          </Button>
        </div>

        {/* 고른 사람을 위에서 한눈에 보고 바로 뺄 수 있게 한다. 한 줄 고정 높이라 모달 크기가 흔들리지 않는다. */}
        <div
          ref={chipRowRef}
          aria-label="선택한 참석자"
          // 데스크톱의 가로 스크롤바는 고정 높이 안쪽을 차지한다 — h-9에선 칩 위아래가 잘렸다. 스크롤바는 끌어서 넘길 수 있게
          // 남겨 두고(얇게), 줄 높이를 스크롤바까지 들어갈 만큼 둔다. 마우스 휠 세로 굴림도 가로 스크롤로 바꿔 준다.
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
          }}
          className="shrink-0 h-11 flex items-center gap-1.5 overflow-x-auto overflow-y-hidden whitespace-nowrap [scrollbar-width:thin]"
        >
          {selectedPlayers.length === 0 ? (
            <span className="text-xs text-gray-400">선택한 참석자가 여기에 모여요</span>
          ) : (
            selectedPlayers.map((p) => (
              <span
                key={p.id}
                className="shrink-0 inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 pl-2.5 pr-1 py-1 text-xs font-medium text-blue-800"
              >
                {p.name}
                <button
                  type="button"
                  onClick={() => toggle(p.id)}
                  aria-label={`${p.name} 선택 해제`}
                  className="rounded-full p-0.5 text-blue-500 hover:bg-blue-100 hover:text-blue-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto border rounded-md divide-y">
          {filtered.length === 0 ? (
            <div className="text-center py-8 text-sm text-gray-500">
              {players.length === 0 ? '선수가 없습니다' : '검색 결과가 없습니다'}
            </div>
          ) : (
            filtered.map((p) => {
              const selected = selectedIds.has(p.id);
              return (
                <button
                  key={p.id}
                  onClick={() => toggle(p.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 text-left hover:bg-gray-50 transition-colors ${
                    selected ? 'bg-blue-50' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={selected}
                      readOnly
                      className="h-4 w-4 accent-blue-600 shrink-0 pointer-events-none"
                    />
                    <span className="text-lg shrink-0">{getGenderIcon(p.gender)}</span>
                    <span className="font-medium truncate">{p.name}</span>
                    {p.skillLevel && <Badge className={getSkillColor(p.skillLevel)}>{p.skillLevel}</Badge>}
                  </div>
                  {selected && <Check className="h-4 w-4 text-blue-600 shrink-0" />}
                </button>
              );
            })
          )}
        </div>

        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onClose} className="flex-1">
            취소
          </Button>
          <Button type="button" onClick={handleConfirm} className="flex-1">
            확정 ({selectedIds.size}명)
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
