import styled from 'styled-components';

export const SliderWrapper = styled.label`
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 1rem;
  margin-bottom: 0.2rem;
  font-size: 14px;
  /* The speaker icons and the L / R words take the theme's text colour, not
     the page's. */
  color: ${(props) => props.theme.textColor};
`;
