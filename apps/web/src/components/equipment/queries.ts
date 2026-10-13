import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { Catalog, Equipment, EquipmentType, Reference } from './types';
export const useEquipmentTypes = () =>
  useQuery({
    queryKey: ['equipment-types'],
    queryFn: async () => (await api.get<EquipmentType[]>('/equipment-types')).data,
  });
export const useEquipmentCatalog = () =>
  useQuery({
    queryKey: ['equipment-catalog'],
    queryFn: async () => (await api.get<Catalog>('/equipment-types/catalog')).data,
    staleTime: Infinity,
  });
export const useEquipment = () =>
  useQuery({ queryKey: ['equipment'], queryFn: async () => (await api.get<Equipment[]>('/equipment')).data });
export const useEquipmentDetail = (id: number) =>
  useQuery({
    queryKey: ['equipment', id],
    queryFn: async () => (await api.get<Equipment>(`/equipment/${id}`)).data,
    enabled: Number.isSafeInteger(id) && id > 0,
  });
export const useEquipmentReferences = () =>
  useQuery({
    queryKey: ['equipment-references'],
    queryFn: async () => (await api.get<Reference[]>('/equipment/references')).data,
  });
