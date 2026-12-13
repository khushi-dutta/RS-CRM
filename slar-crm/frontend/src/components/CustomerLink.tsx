import React from 'react';
import { useNavigate } from 'react-router-dom';

interface CustomerLinkProps {
  name: string;
  customerId?: string | null;
  customerCode?: string | null;
}

export const CustomerLink: React.FC<CustomerLinkProps> = ({ name, customerId, customerCode }) => {
  const navigate = useNavigate();

  return (
    <div onClick={(e) => e.stopPropagation()} className="min-w-0">
      {customerId ? (
        <button
          type="button"
          className="bg-transparent border-0 p-0 font-medium text-[#0071E3] cursor-pointer hover:underline text-left truncate max-w-full block"
          onClick={() => navigate(`/customer/${customerId}`)}
        >
          {name}
        </button>
      ) : (
        <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">{name}</div>
      )}
      {customerCode && (
        <div className="text-[11.5px] text-[#6E6E73] font-mono tabular-nums truncate">
          {customerCode}
        </div>
      )}
    </div>
  );
};

export default CustomerLink;
