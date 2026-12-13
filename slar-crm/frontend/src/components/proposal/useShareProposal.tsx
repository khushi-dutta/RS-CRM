import { useState } from 'react';
import { Alert, Button, Input, Modal, Space, message } from 'antd';
import { CopyOutlined, MailOutlined, WhatsAppOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';

interface Contact { name?: string; phone?: string; email?: string }

/** Digits for wa.me; a 10-digit number is taken as Indian. */
const whatsappNumber = (phone = '') => {
  const digits = phone.replace(/\D/g, '').replace(/^0+/, '');
  return digits.length === 10 ? `91${digits}` : digits;
};

/**
 * Gets the customer's link for a saved proposal and shows ways to share it.
 * The CRM does not send messages itself, so the salesperson sends the link from their own WhatsApp or email.
 */
export function useShareProposal(contact?: Contact | null) {
  const [link, setLink] = useState<string | null>(null);

  const share = async (proposalId: string, { markSent }: { markSent: boolean }) => {
    const action = markSent ? 'send' : 'generate-link';
    const { data } = await api.post(`/proposals/${proposalId}/${action}`);
    setLink(`${window.location.origin}/proposal/view/${data.data.token}`);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!);
      message.success('Link copied');
    } catch {
      message.warning('Could not copy. Please select the link and copy it.');
    }
  };

  const text = `Hello ${contact?.name || ''}, here is your solar proposal: ${link}`;

  const shareModal = (
    <Modal title="Share Proposal" open={!!link} onCancel={() => setLink(null)} footer={<Button onClick={() => setLink(null)}>Done</Button>}>
      <Space direction="vertical" className="w-full" size="middle">
        <Alert type="info" showIcon message="Send this link to the customer yourself. It opens without a login and works for 30 days." />
        <Input value={link || ''} readOnly addonAfter={<CopyOutlined onClick={copy} aria-label="Copy link" />} />
        <Space wrap>
          <Button
            type="primary"
            icon={<WhatsAppOutlined />}
            disabled={!contact?.phone}
            href={`https://wa.me/${whatsappNumber(contact?.phone)}?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            WhatsApp
          </Button>
          <Button
            icon={<MailOutlined />}
            disabled={!contact?.email}
            href={`mailto:${contact?.email}?subject=${encodeURIComponent('Your solar proposal')}&body=${encodeURIComponent(text)}`}
          >
            Email
          </Button>
          <Button href={link || undefined} target="_blank" rel="noopener noreferrer">Open</Button>
        </Space>
      </Space>
    </Modal>
  );

  return { share, shareModal };
}
