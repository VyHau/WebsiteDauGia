import client from './client';

export const getAdminOverview = (days = 30) => client.get('/admin/overview', { params: { days } });
export const getAdminResource = (resource, params = {}) => client.get(`/admin/resources/${resource}`, { params });
export const getAdminRecord = (resource, id) => client.get(`/admin/resources/${resource}/${id}`);
export const createCategory = (payload) => client.post('/admin/categories', payload);
export const updateCategory = (id, payload) => client.patch(`/admin/categories/${id}`, payload);
export const deleteCategory = (id) => client.delete(`/admin/categories/${id}`);
export const setAccountStatus = (id, payload) => client.patch(`/admin/users/${id}/account-status`, payload);
export const resolveDispute = (id, payload) => client.post(`/admin/disputes/${id}/resolve`, payload);
export const createAdminNotification = payload => client.post('/admin/notifications', payload);
