import React from 'react';

const STAR_PATH = 'M12 2.25 14.98 8.3l6.67.97-4.82 4.7 1.14 6.64L12 17.47l-5.97 3.14 1.14-6.64-4.82-4.7 6.67-.97L12 2.25Z';

interface StarIconProps {
  fill?: number;
  className?: string;
}

export const StarIcon: React.FC<StarIconProps> = ({ fill = 0, className }) => {
  const amount = Math.max(0, Math.min(1, Number.isFinite(fill) ? fill : 0));
  return <span className={`star-icon ${className || ''}`.trim()} aria-hidden="true">
    <svg className="star-icon-empty" viewBox="0 0 24 24" focusable="false"><path d={STAR_PATH} /></svg>
    {amount > 0 && <span className="star-icon-fill" style={{ width: `${amount * 100}%` }}>
      <svg viewBox="0 0 24 24" focusable="false"><path d={STAR_PATH} /></svg>
    </span>}
  </span>;
};

interface StarRatingProps {
  rating: number;
  showValue?: boolean;
  className?: string;
}

/** Inline SVG keeps 1–5 star ratings independent of the user's installed fonts. */
export const StarRating: React.FC<StarRatingProps> = ({ rating, showValue = false, className }) => {
  const value = Math.max(0, Math.min(5, Number.isFinite(Number(rating)) ? Number(rating) : 0));
  return <span className={`star-rating ${className || ''}`.trim()} role="img" aria-label={`${value.toFixed(1)} out of 5 stars`}>
    <span className="star-rating-icons" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((index) => <StarIcon key={index} fill={value - index} />)}
    </span>
    {showValue && <span className="star-rating-value">{value.toFixed(1)} / 5</span>}
  </span>;
};
