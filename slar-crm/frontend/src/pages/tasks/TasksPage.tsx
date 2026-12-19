import { useState, useEffect, useMemo } from 'react';
import { Modal, Form, Input, Select, DatePicker, message, Row, Col, Checkbox } from 'antd';
import { Plus, CheckCircle2, Clock, AlertCircle, ListTodo, Trash2, Edit2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import dayjs from 'dayjs';
import { KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { TextArea } = Input;
const { RangePicker } = DatePicker;

interface Task {
  id: string;
  title: string;
  description?: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'TODO' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  dueDate?: string;
  createdBy: string;
  assignedTo?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  creator: { id: string; name: string; email: string; role: string };
  assignee?: { id: string; name: string; email: string; role: string };
}

interface TaskStats {
  total: number;
  todo: number;
  inProgress: number;
  completed: number;
  overdue: number;
}

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stats, setStats] = useState<TaskStats | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [drawerTask, setDrawerTask] = useState<Task | null>(null);
  const [form] = Form.useForm();
  const user = useAuthStore((s) => s.user);

  const [filters, setFilters] = useState({
    status: 'ALL',
    priority: undefined as string | undefined,
    search: '',
    dateRange: undefined as [dayjs.Dayjs, dayjs.Dayjs] | undefined,
  });

  const handleCreate = () => {
    setEditingTask(null);
    form.resetFields();
    form.setFieldsValue({ priority: 'MEDIUM', status: 'TODO' });
    setIsModalOpen(true);
  };

  usePageHeader(
    {
      breadcrumbs: ['Workspace', 'Tasks'],
      title: 'My Tasks',
      primaryAction: (
        <Button variant="primary" size="compact" icon={<Plus size={14} strokeWidth={1.75} />} onClick={handleCreate}>
          New Task
        </Button>
      ),
    },
    []
  );

  useEffect(() => {
    fetchTasks();
    fetchStats();
    fetchUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.status, filters.priority, filters.search, filters.dateRange]);

  const fetchTasks = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filters.status && filters.status !== 'ALL') params.append('status', filters.status);
      if (filters.priority) params.append('priority', filters.priority);
      if (filters.search) params.append('search', filters.search);
      if (filters.dateRange && filters.dateRange[0] && filters.dateRange[1]) {
        params.append('startDate', filters.dateRange[0].startOf('day').toISOString());
        params.append('endDate', filters.dateRange[1].endOf('day').toISOString());
      }

      const response = await api.get(`/tasks?${params.toString()}`);
      setTasks(response.data.tasks);
    } catch {
      message.error('Failed to fetch tasks');
    } finally {
      setLoading(false);
    }
  };

  const fetchStats = async () => {
    try {
      const response = await api.get('/tasks/stats');
      setStats(response.data);
    } catch {
      console.error('Failed to fetch stats');
    }
  };

  const fetchUsers = async () => {
    try {
      const response = await api.get('/users');
      const userData = response.data.success ? response.data.data : response.data;
      setUsers(Array.isArray(userData) ? userData : []);
    } catch {
      setUsers([]);
    }
  };

  const handleEdit = (task: Task) => {
    setEditingTask(task);
    form.setFieldsValue({
      ...task,
      dueDate: task.dueDate ? dayjs(task.dueDate) : null,
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (values: any) => {
    try {
      const payload = {
        ...values,
        dueDate: values.dueDate ? values.dueDate.toISOString() : null,
      };

      if (editingTask) {
        await api.put(`/tasks/${editingTask.id}`, payload);
        message.success('Task updated');
      } else {
        await api.post('/tasks', payload);
        message.success('Task created');
      }

      setIsModalOpen(false);
      form.resetFields();
      fetchTasks();
      fetchStats();
    } catch {
      message.error('Failed to save task');
    }
  };

  const handleDelete = async (id: string) => {
    Modal.confirm({
      title: 'Delete Task',
      content: 'Are you sure you want to delete this task?',
      okText: 'Delete',
      okType: 'danger',
      onOk: async () => {
        try {
          await api.delete(`/tasks/${id}`);
          message.success('Task deleted');
          fetchTasks();
          fetchStats();
        } catch {
          message.error('Failed to delete task');
        }
      },
    });
  };

  const handleStatusChange = async (taskId: string, newStatus: string) => {
    try {
      await api.put(`/tasks/${taskId}`, { status: newStatus });
      message.success('Status updated');
      fetchTasks();
      fetchStats();
    } catch {
      message.error('Failed to update status');
    }
  };

  const handleCheckboxToggle = async (taskId: string, currentStatus: string) => {
    const newStatus = currentStatus === 'COMPLETED' ? 'TODO' : 'COMPLETED';
    await handleStatusChange(taskId, newStatus);
  };

  const sortedTasks = useMemo(() => {
    return [...tasks].sort((a, b) => {
      if (a.status === 'COMPLETED' && b.status !== 'COMPLETED') return 1;
      if (a.status !== 'COMPLETED' && b.status === 'COMPLETED') return -1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [tasks]);

  const columns = [
    {
      title: '',
      key: 'checkbox',
      width: 44,
      render: (_: any, record: Task) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={record.status === 'COMPLETED'}
            onChange={() => handleCheckboxToggle(record.id, record.status)}
            disabled={loading}
          />
        </div>
      ),
    },
    {
      title: 'Task',
      dataIndex: 'title',
      key: 'title',
      render: (text: string, record: Task) => (
        <div className={record.status === 'COMPLETED' ? 'opacity-60' : ''}>
          <div className={`font-medium text-[#1D1D1F] dark:text-[#F5F5F7] ${record.status === 'COMPLETED' ? 'line-through' : ''}`}>
            {text}
          </div>
          {record.description && (
            <div className="text-[12px] text-[#6E6E73] truncate max-w-[260px]">{record.description}</div>
          )}
        </div>
      ),
    },
    {
      title: 'Priority',
      dataIndex: 'priority',
      key: 'priority',
      render: (priority: string) => <StatusBadge status={priority} />,
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (status: string, record: Task) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Select
            value={status}
            onChange={(value) => handleStatusChange(record.id, value)}
            style={{ width: 132 }}
            size="small"
          >
            <Select.Option value="TODO">To Do</Select.Option>
            <Select.Option value="IN_PROGRESS">In Progress</Select.Option>
            <Select.Option value="COMPLETED">Completed</Select.Option>
            <Select.Option value="CANCELLED">Cancelled</Select.Option>
          </Select>
        </div>
      ),
    },
    {
      title: 'Assignee',
      dataIndex: 'assignee',
      key: 'assignee',
      render: (assignee: Task['assignee'], record: Task) => {
        if (!assignee) {
          return record.createdBy === user?.id ? (
            <StatusBadge status="INFO" dot={false} label="Personal" />
          ) : (
            <span className="text-[#86868B]">Unassigned</span>
          );
        }
        return (
          <div>
            <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{assignee.name}</div>
            <div className="text-[11.5px] text-[#6E6E73]">{assignee.role.replace(/_/g, ' ')}</div>
          </div>
        );
      },
    },
    {
      title: 'Due Date',
      dataIndex: 'dueDate',
      key: 'dueDate',
      render: (date: string, task: any) => {
        if (!date) return <span className="text-[#86868B]">—</span>;
        const dueDate = dayjs(date);
        // A finished or cancelled task is never late
        const isOpen = task?.status !== 'COMPLETED' && task?.status !== 'CANCELLED';
        const isOverdue = isOpen && dueDate.isBefore(dayjs()) && dueDate.isValid();
        return (
          <span className={`tabular-nums ${isOverdue ? 'text-[#B91C1C] font-semibold' : 'text-[#6E6E73]'}`}>
            {dueDate.format('MMM DD, YYYY')}
          </span>
        );
      },
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: any, record: Task) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon" aria-label="Edit task" icon={<Edit2 size={14} />} onClick={() => handleEdit(record)} />
          {record.createdBy === user?.id && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete task"
              icon={<Trash2 size={14} className="text-[#B91C1C]" />}
              onClick={() => handleDelete(record.id)}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          My Tasks
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Manage your assigned tasks, deadlines, and team delegations
        </p>
      </div>

      {stats && (
        <KpiStrip cols={4}>
          <KpiCard label="Total Tasks" value={stats.total} icon={<ListTodo size={16} strokeWidth={1.5} />} />
          <KpiCard label="In Progress" value={stats.inProgress} trend={`${stats.todo} to do`} trendVariant="info" icon={<Clock size={16} strokeWidth={1.5} />} />
          <KpiCard label="Completed" value={stats.completed} trendVariant="success" trend="Done" icon={<CheckCircle2 size={16} strokeWidth={1.5} />} />
          <KpiCard label="Overdue" value={stats.overdue} trendVariant={stats.overdue > 0 ? 'danger' : 'neutral'} trend={stats.overdue > 0 ? 'Action needed' : 'On schedule'} icon={<AlertCircle size={16} strokeWidth={1.5} />} />
        </KpiStrip>
      )}

      <DataTable
        columns={columns}
        dataSource={sortedTasks}
        loading={loading}
        rowKey="id"
        onRowClick={(record) => setDrawerTask(record)}
        emptyTitle="No tasks found"
        emptyDescription="Create a task or adjust your status and priority filters."
        emptyActionLabel="New Task"
        onEmptyAction={handleCreate}
        toolbar={{
          searchValue: filters.search,
          onSearchChange: (val) => setFilters({ ...filters, search: val }),
          searchPlaceholder: 'Search tasks...',
          activeTab: filters.status,
          onTabChange: (val) => setFilters({ ...filters, status: val }),
          tabs: [
            { key: 'ALL', label: 'All' },
            { key: 'TODO', label: 'To Do' },
            { key: 'IN_PROGRESS', label: 'In Progress' },
            { key: 'COMPLETED', label: 'Completed' },
          ],
          filters: (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <Select
                placeholder="Priority"
                allowClear
                className="w-full sm:w-auto min-w-[120px]"
                value={filters.priority}
                onChange={(value) => setFilters({ ...filters, priority: value })}
              >
                <Select.Option value="LOW">Low</Select.Option>
                <Select.Option value="MEDIUM">Medium</Select.Option>
                <Select.Option value="HIGH">High</Select.Option>
                <Select.Option value="URGENT">Urgent</Select.Option>
              </Select>
              <RangePicker
                placeholder={['Start', 'End']}
                onChange={(dates) => setFilters({ ...filters, dateRange: dates as [dayjs.Dayjs, dayjs.Dayjs] | undefined })}
                format="MMM DD, YYYY"
              />
            </div>
          ),
        }}
      />

      <SlideOverDrawer
        open={!!drawerTask}
        onClose={() => setDrawerTask(null)}
        title={drawerTask?.title || ''}
        subtitle={
          drawerTask ? (
            <>
              <StatusBadge status={drawerTask.priority} />
              <StatusBadge status={drawerTask.status} />
            </>
          ) : null
        }
        headerExtra={
          drawerTask ? (
            <Button variant="secondary" size="compact" onClick={() => { handleEdit(drawerTask); setDrawerTask(null); }}>
              Edit
            </Button>
          ) : null
        }
      >
        {drawerTask && (
          <div className="space-y-4">
            {drawerTask.description && (
              <div className="text-[13.5px] text-[#1D1D1F] dark:text-[#F5F5F7] leading-relaxed">
                {drawerTask.description}
              </div>
            )}
            <div className="bg-[#F9FAFB] rounded-[10px] p-4 border border-[rgba(0,0,0,0.07)] space-y-2.5 text-[13px]">
              <div className="flex justify-between"><span className="text-[#6E6E73]">Created By</span><span className="font-medium">{drawerTask.creator?.name}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Assigned To</span><span className="font-medium">{drawerTask.assignee?.name || 'Personal / Unassigned'}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Due Date</span><span className="tabular-nums">{drawerTask.dueDate ? dayjs(drawerTask.dueDate).format('MMM DD, YYYY') : 'No due date'}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Created</span><span className="tabular-nums">{dayjs(drawerTask.createdAt).format('MMM DD, YYYY')}</span></div>
            </div>
          </div>
        )}
      </SlideOverDrawer>

      <Modal
        title={editingTask ? 'Edit Task' : 'Create New Task'}
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        footer={null}
        width={520}
      >
        <Form form={form} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false} onFinish={handleSubmit}>
          <Form.Item name="title" label="Task Title" rules={[{ required: true, message: 'Please enter a title' }]}>
            <Input placeholder="Enter task title" />
          </Form.Item>

          <Form.Item name="description" label="Description">
            <TextArea rows={3} placeholder="Enter task details..." />
          </Form.Item>

          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="priority" label="Priority" rules={[{ required: true }]}>
                <Select>
                  <Select.Option value="LOW">Low</Select.Option>
                  <Select.Option value="MEDIUM">Medium</Select.Option>
                  <Select.Option value="HIGH">High</Select.Option>
                  <Select.Option value="URGENT">Urgent</Select.Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="status" label="Status" rules={[{ required: true }]}>
                <Select>
                  <Select.Option value="TODO">To Do</Select.Option>
                  <Select.Option value="IN_PROGRESS">In Progress</Select.Option>
                  <Select.Option value="COMPLETED">Completed</Select.Option>
                  <Select.Option value="CANCELLED">Cancelled</Select.Option>
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="dueDate" label="Due Date">
                <DatePicker className="w-full" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="assignedTo" label="Assign To">
                <Select
                  placeholder="Select user (optional)"
                  allowClear
                  showSearch
                  filterOption={(input, option) =>
                    String(option?.children || '').toLowerCase().includes(input.toLowerCase())
                  }
                >
                  {users.map((u) => (
                    <Select.Option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit">{editingTask ? 'Update Task' : 'Create Task'}</Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
}
