import React, { useState, useMemo } from 'react';
import { Tree, Row, Col, Avatar, Divider, message, Select, Spin, Alert, Empty } from 'antd';
import { Network, User, AlertCircle, Clock, CheckCircle2 } from 'lucide-react';
import type { DataNode, TreeProps } from 'antd/es/tree';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { roleLabel } from '../../lib/roles';
import { Card } from '../../components/ui/Card';
import { StatusBadge } from '../../components/ui/Badge';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

interface TeamNode {
  id: string;
  userId: string;
  name: string;
  role: string;
  level: number;
  supervisorId: string | null;
  path: string;
  directReports: number;
  isActive: boolean;
}

interface UserModel {
  id: string;
  name: string;
  email: string;
  role: string;
  dealerId?: string | null;
  isActive?: boolean;
}

const UNASSIGNED_ROOT_KEY = 'UNASSIGNED_MEMBERS_POOL';

const TeamArchitecture: React.FC = () => {
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  usePageHeader({
    breadcrumbs: ['Admin', 'Team Architecture'],
    title: 'Team Architecture',
  });

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: async () => {
      const res = await api.get('/users?isActive=true');
      return res.data.data as UserModel[];
    },
  });

  const hierarchyQuery = useQuery({
    queryKey: ['team-hierarchy'],
    queryFn: async () => {
      const res = await api.get('/team/hierarchy/tree');
      return res.data.data as TeamNode[];
    },
  });

  const { data: usersResponse, isLoading: isLoadingUsers } = usersQuery;
  const { data: hierarchyResponse, isLoading: isLoadingHierarchy } = hierarchyQuery;

  const updateHierarchyMutation = useMutation({
    mutationFn: async (payload: { userId: string; newSupervisorId: string | null; action: 'MOVE' | 'ASSIGN' | 'REMOVE' }) => {
      const res = await api.post('/team/hierarchy/update', payload);
      return res.data;
    },
    onSuccess: () => {
      message.success('Team hierarchy updated');
      queryClient.invalidateQueries({ queryKey: ['team-hierarchy'] });
    },
    onError: (err: any) => {
      message.error(errorText(err, 'Failed to update hierarchy'));
    },
  });

  const { data: performanceResponse, isLoading: isLoadingPerformance } = useQuery({
    queryKey: ['performance', selectedUserId],
    queryFn: async () => {
      if (!selectedUserId) return null;
      try {
        const res = await api.get(`/performance/users/${selectedUserId}`);
        return res.data.data;
      } catch (err: any) {
        if (err.response?.status === 404) return { error: 'No data' };
        throw err;
      }
    },
    enabled: !!selectedUserId && selectedUserId !== UNASSIGNED_ROOT_KEY,
  });

  const treeData = useMemo(() => {
    if (!usersResponse || !hierarchyResponse) return [];

    const nodes: Record<string, DataNode> = {};
    const assignedUserIds = new Set<string>();

    hierarchyResponse.forEach((node) => {
      assignedUserIds.add(node.userId);
      nodes[node.userId] = {
        title: (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{node.name}</span>
            <span className="text-[11px] font-medium text-[#0062C4] bg-[#EAF3FF] px-2 py-0.5 rounded-full">
              {roleLabel(node.role)}
            </span>
          </div>
        ),
        key: node.userId,
        children: [],
        icon: <User size={15} strokeWidth={1.5} className="text-[#0071E3]" />,
      };
    });

    const roots: DataNode[] = [];
    hierarchyResponse.forEach((node) => {
      if (node.supervisorId && nodes[node.supervisorId]) {
        (nodes[node.supervisorId].children as DataNode[]).push(nodes[node.userId]);
      } else {
        roots.push(nodes[node.userId]);
      }
    });

    const unassignedUsers = usersResponse.filter((u) => !assignedUserIds.has(u.id));

    const unassignedNode: DataNode = {
      title: (
        <span className="font-semibold text-[#6E6E73] uppercase text-[11px] tracking-[0.04em]">
          Unassigned Pool ({unassignedUsers.length})
        </span>
      ),
      key: UNASSIGNED_ROOT_KEY,
      icon: <Network size={15} strokeWidth={1.5} className="text-[#6E6E73]" />,
      children: unassignedUsers.map((u) => ({
        title: (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[#1D1D1F]">{u.name}</span>
            <span className="text-[11px] text-[#6E6E73] dark:text-[#D1D1D6] bg-[#F2F2F7] dark:bg-white/10 px-1.5 py-0.5 rounded">
              {roleLabel(u.role)}
            </span>
          </div>
        ),
        key: u.id,
        isLeaf: true,
        icon: <User size={15} strokeWidth={1.5} className="text-[#86868B]" />,
      })),
    };

    return [
      {
        title: 'Organization Chart',
        key: 'ORG_ROOT',
        selectable: false,
        icon: <Network size={15} strokeWidth={1.5} className="text-[#157F3D]" />,
        children: roots,
      },
      unassignedNode,
    ];
  }, [usersResponse, hierarchyResponse]);

  const onSelect: TreeProps['onSelect'] = (selectedKeys) => {
    if (selectedKeys.length > 0) {
      const key = selectedKeys[0] as string;
      if (key !== UNASSIGNED_ROOT_KEY && key !== 'ORG_ROOT') {
        setSelectedUserId(key);
      } else {
        setSelectedUserId(null);
      }
    } else {
      setSelectedUserId(null);
    }
  };

  const onDrop: TreeProps['onDrop'] = (info) => {
    const dragKey = info.dragNode.key as string;
    const dropKey = info.node.key as string;

    if (dragKey === UNASSIGNED_ROOT_KEY || dragKey === 'ORG_ROOT') {
      message.warning('Structural root elements cannot be moved');
      return;
    }

    if (dropKey === UNASSIGNED_ROOT_KEY || (info.node.key as string).startsWith(UNASSIGNED_ROOT_KEY + '-')) {
      updateHierarchyMutation.mutate({
        userId: dragKey,
        newSupervisorId: null,
        action: 'REMOVE',
      });
      return;
    }

    if (!info.dropToGap) {
      updateHierarchyMutation.mutate({
        userId: dragKey,
        newSupervisorId: dropKey === 'ORG_ROOT' ? null : dropKey,
        action: 'ASSIGN',
      });
    } else {
      const dropNodeData = hierarchyResponse?.find((h) => h.userId === dropKey);
      const supervisorId = dropNodeData?.supervisorId || null;
      updateHierarchyMutation.mutate({
        userId: dragKey,
        newSupervisorId: supervisorId,
        action: 'MOVE',
      });
    }
  };

  const selectedUserDetails = usersResponse?.find((u) => u.id === selectedUserId);
  const selectedHierarchyNode = hierarchyResponse?.find((h) => h.userId === selectedUserId);

  // Nobody can report to themselves or to a person below them
  const managerOptions = (usersResponse || [])
    .filter((u) => u.id !== selectedUserId)
    .filter((u) => !hierarchyResponse?.some((h) => h.userId === u.id && h.path.includes(`/${selectedUserId}/`)))
    .map((u) => ({ value: u.id, label: `${u.name} (${roleLabel(u.role)})` }));

  const setManager = (value: string) => {
    if (!selectedUserId) return;
    if (value === 'NONE') updateHierarchyMutation.mutate({ userId: selectedUserId, newSupervisorId: null, action: 'REMOVE' });
    else updateHierarchyMutation.mutate({ userId: selectedUserId, newSupervisorId: value === 'TOP' ? null : value, action: 'ASSIGN' });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Team Architecture
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Configure reporting lines and inspect subordinate execution health
        </p>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={24} md={14} lg={16}>
          <Card title="Reporting Hierarchy" className="min-h-[560px] h-full">
            <div className="bg-[#EAF3FF] text-[#0062C4] px-3.5 py-2.5 rounded-[8px] mb-4 text-[12.5px] flex items-start gap-2">
              <AlertCircle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span>
                Drag a person onto their manager, or select them and choose the manager on the right. Drop them back into the Unassigned Pool to detach them.
              </span>
            </div>

            <LoadError queries={[usersQuery, hierarchyQuery]} message="The team could not be loaded" />
            {isLoadingUsers || isLoadingHierarchy ? (
              <div className="flex justify-center p-12"><Spin size="large" /></div>
            ) : (
              <Tree
                showIcon
                defaultExpandAll
                draggable={{ icon: false }}
                treeData={treeData}
                onSelect={onSelect}
                onDrop={onDrop}
                blockNode
                className="text-[13.5px] bg-transparent org-tree"
              />
            )}
          </Card>
        </Col>

        <Col xs={24} md={10} lg={8}>
          {selectedUserId && selectedUserDetails ? (
            <Card title="Member Performance" className="h-full">
              <div className="text-center mb-5 relative">
                <div className="absolute top-0 right-0">
                  <StatusBadge
                    status={selectedUserDetails.isActive === false ? 'INACTIVE' : 'ACTIVE'}
                    label={selectedUserDetails.isActive === false ? 'Inactive' : 'Active'}
                  />
                </div>
                <Avatar size={56} className="bg-[#EAF3FF] text-[#0071E3] font-semibold mb-2.5" icon={<User size={26} />} />
                <h2 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
                  {selectedUserDetails.name}
                </h2>
                <div className="mt-1.5">
                  <StatusBadge status={selectedUserDetails.role} label={roleLabel(selectedUserDetails.role)} dot={false} />
                </div>
              </div>

              <Divider className="my-4" />

              <div className="mb-4">
                <div className="text-[12px] font-medium text-[#6E6E73] mb-1.5">Reports to</div>
                <Select
                  className="w-full"
                  aria-label="Reports to"
                  showSearch
                  optionFilterProp="label"
                  loading={updateHierarchyMutation.isPending}
                  disabled={updateHierarchyMutation.isPending}
                  value={selectedHierarchyNode ? selectedHierarchyNode.supervisorId || 'TOP' : 'NONE'}
                  onChange={setManager}
                  options={[
                    { value: 'NONE', label: 'Nobody (unassigned)' },
                    { value: 'TOP', label: 'Top of the organization' },
                    ...managerOptions,
                  ]}
                />
              </div>

              {isLoadingPerformance ? (
                <div className="flex justify-center py-6"><Spin /></div>
              ) : performanceResponse && !performanceResponse.error ? (
                <div className="space-y-3 tabular-nums">
                  <div className="flex justify-between items-center p-3 bg-[#F9FAFB] dark:bg-white/5 rounded-[8px]">
                    <span className="flex items-center gap-2 text-[13px] text-[#6E6E73]">
                      <CheckCircle2 size={14} className="text-[#157F3D]" /> Completion Rate
                    </span>
                    <span className="font-semibold text-[14px]">{performanceResponse.taskCompletionRate}%</span>
                  </div>

                  <div className="flex justify-between items-center p-3 bg-[#F9FAFB] dark:bg-white/5 rounded-[8px]">
                    <span className="flex items-center gap-2 text-[13px] text-[#6E6E73]">
                      <Clock size={14} className="text-[#0071E3]" /> Avg Response
                    </span>
                    <span className="font-semibold text-[14px]">{performanceResponse.averageResponseTime} hrs</span>
                  </div>

                  <div
                    className={`flex justify-between items-center p-3 rounded-[8px] ${
                      performanceResponse.overdueTaskCount > 0 ? 'bg-[#FEECEC] text-[#B91C1C]' : 'bg-[#F9FAFB] dark:bg-white/5'
                    }`}
                  >
                    <span className="flex items-center gap-2 text-[13px]">
                      <AlertCircle size={14} /> Overdue Tasks
                    </span>
                    <span className="font-semibold text-[14px]">{performanceResponse.overdueTaskCount}</span>
                  </div>

                  {performanceResponse.overdueTaskCount > 0 && (
                    <Alert
                      type="error"
                      showIcon
                      message="Escalation active"
                      description="Delayed tasks exceeded the 2-day threshold."
                    />
                  )}
                </div>
              ) : (
                <Empty description="No performance history snapshot found." image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}

            </Card>
          ) : (
            <Card className="h-full flex items-center justify-center min-h-[300px]">
              <div className="flex flex-col items-center text-center py-8 px-4 text-[#6E6E73]">
                <Network size={28} strokeWidth={1.5} className="text-[#86868B] mb-2.5" />
                <p className="text-[13px] m-0">
                  Select a team member from the hierarchy tree to inspect reporting paths and performance metrics.
                </p>
              </div>
            </Card>
          )}
        </Col>
      </Row>

      <style>{`
        .org-tree .ant-tree-node-content-wrapper {
          border-radius: 8px !important;
          padding: 3px 8px !important;
          display: flex !important;
          align-items: center;
          gap: 6px;
        }
        .org-tree .ant-tree-treenode-selected .ant-tree-node-content-wrapper {
          background-color: rgba(0, 113, 227, 0.08) !important;
        }
        .org-tree .ant-tree-drop-indicator {
          background-color: #0071E3 !important;
          height: 2px !important;
        }
      `}</style>
    </div>
  );
};

export default TeamArchitecture;
