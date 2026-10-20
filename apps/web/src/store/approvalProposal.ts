import { create } from 'zustand';
export type ApprovalProposal = { method: string; path: string; payload: unknown; epoch: number };
export const useApprovalProposal = create<{ proposal?: ApprovalProposal; set: (proposal?: ApprovalProposal) => void }>(set => ({ set: proposal => set({ proposal }) }));
