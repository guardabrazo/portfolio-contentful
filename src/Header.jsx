import React from 'react';
import './Header.css'; // We'll create this CSS file next for styling

function Header({ onInfoClick, isProjectFocused }) { // Added onInfoClick prop
  const headerClasses = `app-header ${isProjectFocused ? 'project-focused' : ''}`;

  return (
    <header className={headerClasses}>
      <div className="header-name">guardabrazo</div>
      <nav className="header-nav">
        {/* Replaced About/Contact with Info button, removed pill class */}
        <button onClick={onInfoClick} className="header-info-button header-pill-link">info</button>
      </nav>
    </header>
  );
}

export default Header;
