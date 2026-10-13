import type { Room } from '../../types';
export interface PlanArea {
  roomId: number;
  x: number;
  y: number;
  width: number;
  height: number;
  room?: Room;
}
export interface FloorPlan {
  id: number;
  floorId: number;
  name: string;
  fileName: string;
  contentType: string;
  page: number;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
  areas?: PlanArea[];
  _count?: { areas: number };
}
export const planKey = (id: number) => ['floor-plans', 'detail', id] as const;
